// Journées de dépistage — lecture des extractions CSV déposées dans un bucket AWS S3.
//
// Les clés AWS restent ici, côté serveur : le Hub ne voit jamais que la liste des
// fichiers et leur contenu. Lecture seule : rien n'est écrit ni supprimé dans le bucket.
//
// Garde-fous : compte @avisdoc.fr, et droit « journee » (ou super-admin).
//
// Actions :
//   "lister"            → les fichiers .csv du bucket (sous le préfixe configuré) ;
//                         { type: "expertises" } → ceux du dossier des expertises
//   "lire" { keys[] }   → le contenu texte de ces fichiers (50 au plus par appel) ; pour les
//                         expertises, seulement les colonnes lues par le Hub (_shared/extraction-expertises.ts)
//   "lien" { key }      → un lien de téléchargement signé (5 min) du fichier exact du bucket, toutes
//                         colonnes ; le Hub note chaque téléchargement au journal d'audit
//   "csv" { key }       → expertises : le fichier exact plus une colonne calculée « Nombre de photos »
//
// Secrets (Supabase → Edge Functions → Secrets) :
//   AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY   clé d'un utilisateur IAM en lecture seule
//   AWS_REGION           facultatif — défaut eu-west-3 ; une mauvaise région est corrigée seule
//   JOURNEES_S3_BUCKET   facultatif — défaut avisdoc-exports
//   JOURNEES_S3_PREFIX   facultatif — défaut journees-depistage/
//   EXPERTISES_S3_PREFIX facultatif — dossier des expertises ; défaut expertises/

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.99.3";
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { ajouterNombrePhotos, decoderTexte, reduireExpertises } from "../_shared/extraction-expertises.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MODULE = "journee";
const MAX_FICHIERS_PAR_LECTURE = 50;

const env = (k: string) => (Deno.env.get(k) ?? "").trim();
const BUCKET = env("JOURNEES_S3_BUCKET") || "avisdoc-exports";
const PREFIXE = (env("JOURNEES_S3_PREFIX") || "journees-depistage/").replace(/^\/+/, "");
const PREFIXE_EXPERTISES = (env("EXPERTISES_S3_PREFIX") || "expertises/").replace(/^\/+/, "");
/** Corrigée au premier appel si le bucket vit ailleurs (S3 donne sa vraie région). */
let region = env("AWS_REGION") || "eu-west-3";

/** Un bucket dont le nom contient un point casse le certificat en style « hôte » : on passe en style « chemin ». */
const base = () =>
  BUCKET.includes(".") ? `https://s3.${region}.amazonaws.com/${BUCKET}` : `https://${BUCKET}.s3.${region}.amazonaws.com`;

const admin = () => createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));

async function peutJournee(email: string): Promise<boolean> {
  const sb = admin();
  const { data: sa } = await sb.from("admin_superadmins").select("email").ilike("email", email).maybeSingle();
  if (sa) return true;
  const { data: droits } = await sb.from("admin_droits").select("modules").ilike("email", email).maybeSingle();
  return Array.isArray(droits?.modules) && droits.modules.includes(MODULE);
}

/** Requête S3 signée. Mauvaise région : S3 répond 301/400 avec la bonne dans un en-tête ; on rejoue une fois. */
const clientS3 = () =>
  new AwsClient({ accessKeyId: env("AWS_ACCESS_KEY_ID"), secretAccessKey: env("AWS_SECRET_ACCESS_KEY"), region, service: "s3" });

async function s3(chemin: string, method = "GET"): Promise<Response> {
  for (let essai = 0; essai < 2; essai++) {
    const res = await clientS3().fetch(`${base()}${chemin}`, { method, redirect: "manual" });
    const vraie = res.headers.get("x-amz-bucket-region");
    if (essai === 0 && !res.ok && vraie && vraie !== region) {
      await res.body?.cancel();
      region = vraie;
      continue;
    }
    return res;
  }
  throw new Error("S3 injoignable.");
}

const xmlTexte = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const balise = (bloc: string, nom: string) => {
  const m = bloc.match(new RegExp(`<${nom}>([\\s\\S]*?)</${nom}>`));
  return m ? xmlTexte(m[1]) : "";
};

interface Fichier {
  key: string;
  taille: number;
  modifie: string;
}

/** ListObjectsV2, page par page (1 000 objets par page). */
async function lister(prefixe: string): Promise<Fichier[]> {
  const fichiers: Fichier[] = [];
  let jeton = "";
  for (let page = 0; page < 50; page++) {
    const p = new URLSearchParams({ "list-type": "2", "max-keys": "1000" });
    if (prefixe) p.set("prefix", prefixe);
    if (jeton) p.set("continuation-token", jeton);
    const res = await s3(`/?${p}`);
    const xml = await res.text();
    if (!res.ok) throw new Error(`S3 ${res.status} : ${balise(xml, "Code") || xml.slice(0, 200)}`);
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = balise(m[1], "Key");
      if (!/\.csv$/i.test(key)) continue;
      fichiers.push({ key, taille: Number(balise(m[1], "Size")) || 0, modifie: balise(m[1], "LastModified") });
    }
    if (balise(xml, "IsTruncated") !== "true") break;
    jeton = balise(xml, "NextContinuationToken");
    if (!jeton) break;
  }
  return fichiers;
}

const cleSure = (key: unknown): key is string =>
  typeof key === "string" &&
  (key.startsWith(PREFIXE) || key.startsWith(PREFIXE_EXPERTISES)) &&
  /\.csv$/i.test(key) &&
  !key.split("/").includes("..");

async function lire(key: string): Promise<string> {
  const chemin = key.split("/").map(encodeURIComponent).join("/");
  const res = await s3(`/${chemin}`);
  if (!res.ok) throw new Error(`S3 ${res.status} sur ${key}`);
  const octets = new Uint8Array(await res.arrayBuffer());
  // Expertises : seules les colonnes lues par le Hub quittent le serveur (pas de données médicales).
  // Réduites sur les octets : l'extraction complète (20 Mo et plus) n'est jamais décodée en entier.
  return key.startsWith(PREFIXE_EXPERTISES) || /expertise/i.test(key.split("/").pop() ?? "") ? reduireExpertises(octets) : decoderTexte(octets);
}

/** Lien GET présigné (5 min) : le fichier exact, téléchargé sous son nom. */
async function lienSigne(key: string): Promise<string> {
  const chemin = key.split("/").map(encodeURIComponent).join("/");
  // HEAD d'abord : vérifie que le fichier existe et corrige la région si besoin.
  const tete = await s3(`/${chemin}`, "HEAD");
  if (!tete.ok) throw new Error(`S3 ${tete.status} sur ${key}`);
  const nom = (key.split("/").pop() ?? "extraction.csv").replace(/[^\w.-]/g, "_");
  const u = new URL(`${base()}/${chemin}`);
  u.searchParams.set("X-Amz-Expires", "300");
  u.searchParams.set("response-content-disposition", `attachment; filename="${nom}"`);
  const signe = await clientS3().sign(u.toString(), { method: "GET", aws: { signQuery: true } });
  return signe.url;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  try {
    const asUser = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: u } = await asUser.auth.getUser();
    const email = u.user?.email ?? "";
    if (!email.toLowerCase().endsWith("@avisdoc.fr")) return json({ error: "Accès réservé aux comptes @avisdoc.fr." }, 403);
    if (!(await peutJournee(email))) return json({ error: "Le droit « Journée » n'est pas ouvert à ce compte." }, 403);

    const manquants = ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"].filter((k) => !env(k));
    if (manquants.length) {
      return json({ error: `Bucket S3 non configuré : secret(s) manquant(s) ${manquants.join(", ")}.`, nonConfigure: true }, 500);
    }

    const body = await req.json().catch(() => ({}));

    if (body.action === "lister") {
      const prefixe = body.type === "expertises" ? PREFIXE_EXPERTISES : PREFIXE;
      return json({ bucket: BUCKET, prefixe, fichiers: await lister(prefixe) });
    }

    if (body.action === "lire") {
      const keys: unknown[] = Array.isArray(body.keys) ? body.keys : [];
      if (keys.length === 0) return json({ fichiers: [] });
      if (keys.length > MAX_FICHIERS_PAR_LECTURE) return json({ error: `${MAX_FICHIERS_PAR_LECTURE} fichiers au plus par appel.` }, 400);
      if (!keys.every(cleSure)) return json({ error: "Fichier refusé : hors du dossier des extractions." }, 400);
      const fichiers = await Promise.all(
        (keys as string[]).map(async (key) => {
          try {
            return { key, contenu: await lire(key) };
          } catch (e) {
            return { key, erreur: e instanceof Error ? e.message : String(e) };
          }
        }),
      );
      return json({ fichiers });
    }

    if (body.action === "lien") {
      if (!cleSure(body.key)) return json({ error: "Fichier refusé : hors du dossier des extractions." }, 400);
      return json({ url: await lienSigne(body.key) });
    }

    if (body.action === "csv") {
      if (!cleSure(body.key)) return json({ error: "Fichier refusé : hors du dossier des extractions." }, 400);
      const chemin = body.key.split("/").map(encodeURIComponent).join("/");
      const res = await s3(`/${chemin}`);
      if (!res.ok) return json({ error: `S3 ${res.status} sur ${body.key}` }, 502);
      const morceaux = ajouterNombrePhotos(new Uint8Array(await res.arrayBuffer()));
      return new Response(new Blob(morceaux), { headers: { ...cors, "Content-Type": "application/octet-stream" } });
    }

    return json({ error: "Action inconnue." }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
