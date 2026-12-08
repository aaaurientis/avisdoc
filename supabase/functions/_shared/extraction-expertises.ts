// Extraction des expertises (téléexpertises) : décodage et réduction aux colonnes utiles.
// Partagé entre l'Edge Function journees-s3 (qui ne renvoie au Hub que ces colonnes) et le Hub
// (src/admin/lib/expertises.ts). Sans import Deno : testé par vitest (src/admin/lib/expertises.test.ts).
//
// Depuis décembre 2026, l'extraction est complète (571 colonnes : textes médicaux, liens des photos,
// coordonnées des clients…). Le Hub n'en lit qu'une vingtaine : les autres ne quittent pas le serveur.
// Les photos ne sont transmises que comme une liste de zones (jamais leurs liens).

/** En-tête normalisé : minuscules, sans accents ni ponctuation. « date_de_l'événement » → « date de l evenement ». */
export const normaliserEntete = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Colonnes lues par le Hub (en-têtes normalisés) → champ. Ancien format (nov. 2026) puis nouveau (déc. 2026). */
export const COLONNES_EXPERTISES = {
  "identifiant dossier": "id",
  id: "id",
  "date d envoi": "envoi",
  "date de creation": "envoi",
  "date d affectation": "affectation",
  "date affectation": "affectation",
  "date de reponse": "reponse",
  "date reponse": "reponse",
  "delai de traitement h": "delaiH",
  "delai traitement heures": "delaiH",
  requerant: "requerant",
  "requerant email": "requerant",
  "profession requerant": "profession",
  requis: "requis",
  "requis email": "requis",
  recommandation: "recommandation",
  recommendation: "recommandation",
  "delai recommande jours": "delaiRecoJours",
  recommendationnbjour: "delaiRecoJours",
  urgence: "urgent",
  statut: "statut",
  "date evenement": "date",
  "date de l evenement": "date",
  lieu: "lieu",
  "lieu de l evenement": "lieu",
  "numero journee": "numero",
  "jour de l evenement": "numero",
  // Nouveau format : patient (pseudonymisé), réponse du requis, diagnostic préliminaire, photos.
  "patient id": "patientId",
  "patient sexe": "sexe",
  "patient annee de naissance": "anneeNaissance",
  "patient departement": "departementPatient",
  "reponse text": "reponseTexte",
  "diagnostic preliminaire": "diagnostic",
  /** Calculée par reduireExpertises : zone de chaque photo (files.N.BodyPart), séparées par « | ». */
  "zones photos": "photos",
} as const;

export type ChampExpertise = (typeof COLONNES_EXPERTISES)[keyof typeof COLONNES_EXPERTISES];

/**
 * Octets → texte. UTF-8 strict d'abord ; sinon Mac Roman (export Excel Mac : « é » = 0x8E) ou
 * Windows-1252 (« é » = 0xE9), choisi d'après les octets des lettres accentuées les plus courantes.
 */
export function decoderTexte(octets: Uint8Array): string {
  let texte: string;
  try {
    texte = new TextDecoder("utf-8", { fatal: true }).decode(octets);
  } catch {
    let mac = 0;
    let win = 0;
    for (const o of octets) {
      if (o === 0x8e || o === 0x8f || o === 0x88 || o === 0x8d || o === 0x90 || o === 0xd5) mac++;
      else if (o === 0xe9 || o === 0xe8 || o === 0xe0 || o === 0xe7 || o === 0xea) win++;
    }
    texte = new TextDecoder(mac > win ? "macintosh" : "windows-1252").decode(octets);
  }
  return texte.replace(/^\uFEFF/, "");
}

/** Séparateur le plus fréquent de la première ligne (hors guillemets). */
function separateur(texte: string): string {
  const fin = texte.search(/\r?\n/);
  const entete = fin < 0 ? texte : texte.slice(0, fin);
  const n: Record<string, number> = { ";": 0, ",": 0, "\t": 0, "|": 0 };
  let dans = false;
  for (const c of entete) {
    if (c === '"') dans = !dans;
    else if (!dans && c in n) n[c]++;
  }
  const [sep, nb] = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return nb > 0 ? sep : ",";
}

/** CSV → lignes de cellules (guillemets, "" échappés, retours à la ligne dans une cellule). */
export function lignesCsv(texte: string): string[][] {
  const sep = separateur(texte);
  const out: string[][] = [];
  let ligne: string[] = [];
  let cellule = "";
  let debut = 0;
  let dans = false;
  const n = texte.length;
  for (let i = 0; i < n; i++) {
    const c = texte[i];
    if (dans) {
      if (c === '"') {
        cellule += texte.slice(debut, i);
        if (texte[i + 1] === '"') {
          cellule += '"';
          i++;
          debut = i + 1;
        } else {
          dans = false;
          debut = i + 1;
        }
      }
    } else if (c === '"') {
      cellule += texte.slice(debut, i);
      dans = true;
      debut = i + 1;
    } else if (c === sep || c === "\n" || c === "\r") {
      ligne.push(cellule + texte.slice(debut, i));
      cellule = "";
      if (c !== sep) {
        if (c === "\r" && texte[i + 1] === "\n") i++;
        out.push(ligne);
        ligne = [];
      }
      debut = i + 1;
    }
  }
  if (debut < n || cellule !== "" || ligne.length) {
    ligne.push(cellule + texte.slice(debut));
    out.push(ligne);
  }
  return out.filter((l) => l.some((x) => x.trim() !== ""));
}

const cellule = (v: string) => `"${v.replace(/"/g, '""')}"`;

/**
 * Ne garde que les colonnes lues par le Hub (CSV séparé par des virgules, toutes cellules entre
 * guillemets), plus « zones_photos » : la zone de chaque photo (files.N.URL non vide → files.N.BodyPart,
 * « ? » si non précisée). Une extraction sans aucune de ces colonnes est renvoyée telle quelle.
 */
export function reduireExpertises(texte: string): string {
  const lignes = lignesCsv(texte);
  if (!lignes.length) return texte;
  const entete = lignes[0].map(normaliserEntete);
  const garder = entete.map((c, i) => [c in COLONNES_EXPERTISES && c !== "zones photos", i] as const).filter(([ok]) => ok).map(([, i]) => i);
  if (!garder.length) return texte;
  // files.N.URL → files.N.BodyPart
  const photos: [number, number][] = [];
  entete.forEach((c, i) => {
    const m = /^files (\d+) url$/.exec(c);
    if (m) photos.push([i, entete.indexOf(`files ${m[1]} bodypart`)]);
  });
  const sortie = lignes.map((l, k) => {
    const cellules = garder.map((i) => cellule(l[i] ?? ""));
    if (photos.length) {
      const zones = k === 0 ? "zones_photos" : photos.filter(([u]) => (l[u] ?? "").trim()).map(([, b]) => (b >= 0 && (l[b] ?? "").trim()) || "?").join("|");
      cellules.push(cellule(zones));
    }
    return cellules.join(",");
  });
  return sortie.join("\n");
}
