// Journées de dépistage vues côté requérant : lecture de la dernière extraction CSV (S3)
// et sélection des journées d'un requérant par son e-mail.
//
// Même bucket et mêmes secrets que la fonction journees-s3 (AWS_ACCESS_KEY_ID,
// AWS_SECRET_ACCESS_KEY, AWS_REGION, JOURNEES_S3_BUCKET, JOURNEES_S3_PREFIX). Lecture seule.
//
// Rattachement : la colonne e-mail du requérant de l'export (« Email requérant », « Mail
// requérant », « Courriel requérant »…). Tant qu'elle n'existe pas, aucune journée n'est
// rattachée (colonneEmail = false).

import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";

const env = (k: string) => (Deno.env.get(k) ?? "").trim();
const BUCKET = env("JOURNEES_S3_BUCKET") || "avisdoc-exports";
const PREFIXE = (env("JOURNEES_S3_PREFIX") || "journees-depistage/").replace(/^\/+/, "");
let region = env("AWS_REGION") || "eu-west-3";

const base = () =>
  BUCKET.includes(".") ? `https://s3.${region}.amazonaws.com/${BUCKET}` : `https://${BUCKET}.s3.${region}.amazonaws.com`;

export const s3Configure = () => !!env("AWS_ACCESS_KEY_ID") && !!env("AWS_SECRET_ACCESS_KEY");

async function s3(chemin: string): Promise<Response> {
  for (let essai = 0; essai < 2; essai++) {
    const client = new AwsClient({
      accessKeyId: env("AWS_ACCESS_KEY_ID"),
      secretAccessKey: env("AWS_SECRET_ACCESS_KEY"),
      region,
      service: "s3",
    });
    const res = await client.fetch(`${base()}${chemin}`, { redirect: "manual" });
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

const nomDeFichier = (key: string) => (key.split("/").pop() ?? key).toLowerCase();

function dateDansLeNom(key: string): string | null {
  const nom = nomDeFichier(key);
  const m = nom.match(/(\d{4})[-_.]?(\d{2})[-_.]?(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const f = nom.match(/(\d{2})[-_.](\d{2})[-_.](\d{4})/);
  return f ? `${f[3]}-${f[2]}-${f[1]}` : null;
}

/** La clé de l'extraction des journées la plus récente (hors fichiers d'expertises). */
async function derniereExtraction(): Promise<string | null> {
  const fichiers: { key: string; modifie: string }[] = [];
  let jeton = "";
  for (let page = 0; page < 20; page++) {
    const p = new URLSearchParams({ "list-type": "2", "max-keys": "1000", prefix: PREFIXE });
    if (jeton) p.set("continuation-token", jeton);
    const res = await s3(`/?${p}`);
    const xml = await res.text();
    if (!res.ok) throw new Error(`S3 ${res.status} : ${balise(xml, "Code") || xml.slice(0, 200)}`);
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = balise(m[1], "Key");
      if (/\.csv$/i.test(key)) fichiers.push({ key, modifie: balise(m[1], "LastModified") });
    }
    if (balise(xml, "IsTruncated") !== "true") break;
    jeton = balise(xml, "NextContinuationToken");
    if (!jeton) break;
  }
  const journees = fichiers.filter((f) => /journ/.test(nomDeFichier(f.key)));
  const liste = journees.length ? journees : fichiers.filter((f) => !/expertise/.test(nomDeFichier(f.key)));
  const date = (f: { key: string; modifie: string }) => dateDansLeNom(f.key) ?? f.modifie.slice(0, 10);
  liste.sort((a, b) => date(b).localeCompare(date(a)) || b.modifie.localeCompare(a.modifie));
  return liste[0]?.key ?? null;
}

function decoder(octets: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(octets).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(octets).replace(/^\uFEFF/, "");
  }
}

// ── CSV (mêmes règles que src/admin/lib/journees.ts) ────────────────────────────

function separateur(texte: string): string {
  const entete = texte.split(/\r?\n/, 1)[0] ?? "";
  const n: Record<string, number> = { ";": 0, ",": 0, "\t": 0, "|": 0 };
  let q = false;
  for (const c of entete) {
    if (c === '"') q = !q;
    else if (!q && c in n) n[c]++;
  }
  const [sep, nb] = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return nb > 0 ? sep : ",";
}

function decouperCsv(texte: string): string[][] {
  const sep = separateur(texte);
  const lignes: string[][] = [];
  let ligne: string[] = [];
  let cel = "";
  let q = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (q) {
      if (c === '"') {
        if (texte[i + 1] === '"') { cel += '"'; i++; } else q = false;
      } else cel += c;
    } else if (c === '"') q = true;
    else if (c === sep) { ligne.push(cel); cel = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texte[i + 1] === "\n") i++;
      ligne.push(cel); lignes.push(ligne); ligne = []; cel = "";
    } else cel += c;
  }
  if (cel !== "" || ligne.length) { ligne.push(cel); lignes.push(ligne); }
  return lignes.filter((l) => l.some((x) => x.trim() !== ""));
}

const nettoyer = (v: string | undefined) => {
  const s = (v ?? "").trim();
  const m = s.match(/^="(.*)"$/);
  return (m ? m[1] : s).trim();
};

export const normaliser = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9@._-]+/g, " ").trim();

function jourDe(v: string): string {
  const s = nettoyer(v);
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const fr = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return fr ? `${fr[3]}-${fr[2].padStart(2, "0")}-${fr[1].padStart(2, "0")}` : "";
}

const COL_DATE = ["date evenement"];
const COL_CLIENT = ["client"];
const COL_LIEU = ["lieu"];
const COL_SALLE = ["salle"];
const COL_CONTACT = ["nom du contact"];
const COL_TEL = ["telephone du contact"];
const COL_ACCES = ["acces"];
/** En-têtes acceptés pour l'e-mail du requérant (normalisés : minuscules, sans accents). */
const COL_EMAIL = [
  "email requerant", "e mail requerant", "mail requerant", "courriel requerant",
  "requerant email", "requerant e mail", "requerant mail", "adresse email requerant", "email du requerant",
];

export interface JourneeRequerant {
  /** Clé stable : date|client|lieu normalisés. */
  cle: string;
  date: string;
  client: string;
  lieu: string;
  salle: string;
  contact: string;
  telephone: string;
  acces: string;
}

export const cleJournee = (date: string, client: string, lieu: string) =>
  `${date}|${normaliser(client)}|${normaliser(lieu)}`;

export interface LectureExport {
  /** L'export a une colonne e-mail du requérant. */
  colonneEmail: boolean;
  /** Journées par e-mail du requérant (minuscules). */
  parEmail: Map<string, JourneeRequerant[]>;
  fichier: string | null;
}

/** Lit la dernière extraction et range les journées par e-mail du requérant. */
export async function lireJourneesParEmail(): Promise<LectureExport> {
  const key = await derniereExtraction();
  if (!key) return { colonneEmail: false, parEmail: new Map(), fichier: null };
  const res = await s3(`/${key.split("/").map(encodeURIComponent).join("/")}`);
  if (!res.ok) throw new Error(`S3 ${res.status} sur ${key}`);
  const [entete, ...corps] = decouperCsv(decoder(new Uint8Array(await res.arrayBuffer())));
  const norm = (entete ?? []).map((c) => normaliser(c).replace(/[@._-]/g, " ").replace(/\s+/g, " "));
  const col = (noms: string[]) => norm.findIndex((c) => noms.includes(c));
  const iEmail = col(COL_EMAIL);
  const parEmail = new Map<string, JourneeRequerant[]>();
  if (iEmail < 0) return { colonneEmail: false, parEmail, fichier: key };
  const [iDate, iClient, iLieu, iSalle, iContact, iTel, iAcces] =
    [COL_DATE, COL_CLIENT, COL_LIEU, COL_SALLE, COL_CONTACT, COL_TEL, COL_ACCES].map(col);
  const cel = (l: string[], i: number) => (i < 0 ? "" : nettoyer(l[i]));
  for (const l of corps) {
    const email = cel(l, iEmail).toLowerCase();
    const date = jourDe(cel(l, iDate));
    if (!email.includes("@") || !date) continue;
    const j: JourneeRequerant = {
      cle: cleJournee(date, cel(l, iClient), cel(l, iLieu)),
      date,
      client: cel(l, iClient),
      lieu: cel(l, iLieu),
      salle: cel(l, iSalle),
      contact: cel(l, iContact),
      telephone: cel(l, iTel),
      acces: cel(l, iAcces),
    };
    // Plusieurs créneaux le même jour au même endroit = une seule journée.
    for (const e of email.split(/[;,\s]+/).filter((x) => x.includes("@"))) {
      const liste = parEmail.get(e) ?? [];
      if (!liste.some((x) => x.cle === j.cle)) liste.push(j);
      parEmail.set(e, liste);
    }
  }
  for (const l of parEmail.values()) l.sort((a, b) => a.date.localeCompare(b.date));
  return { colonneEmail: true, parEmail, fichier: key };
}
