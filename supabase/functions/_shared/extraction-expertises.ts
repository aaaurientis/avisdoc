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
  // Interrogatoire : réponses fermées (Oui / Non / Inconnue), facteurs de risque de cancer cutané.
  "antecedents de cancers cutanes connus": "atcdCancer",
  "antecedent familial de melanome": "atcdFamilial",
  "phototype clair": "phototypeClair",
  immunodepression: "immunodepression",
  /** Calculée par reduireExpertises : zone de chaque photo (files.N.BodyPart), séparées par « | ». */
  "zones photos": "photos",
} as const;

export type ChampExpertise = (typeof COLONNES_EXPERTISES)[keyof typeof COLONNES_EXPERTISES];

/** UTF-8 valide (vérifié sur les octets, sans créer de texte). */
function estUtf8(o: Uint8Array): boolean {
  const n = o.length;
  for (let i = 0; i < n; i++) {
    const b = o[i];
    if (b < 0x80) continue;
    const suite = b >= 0xc2 && b <= 0xdf ? 1 : b >= 0xe0 && b <= 0xef ? 2 : b >= 0xf0 && b <= 0xf4 ? 3 : -1;
    if (suite < 0 || i + suite >= n) return false;
    for (let k = 1; k <= suite; k++) if ((o[i + k] & 0xc0) !== 0x80) return false;
    i += suite;
  }
  return true;
}

/**
 * Encodage des octets. UTF-8 s'il est valide ; sinon Mac Roman (export Excel Mac : « é » = 0x8E) ou
 * Windows-1252 (« é » = 0xE9), choisi d'après les octets des lettres accentuées les plus courantes.
 */
export function encodageDe(o: Uint8Array): "utf-8" | "macintosh" | "windows-1252" {
  if (estUtf8(o)) return "utf-8";
  let mac = 0;
  let win = 0;
  for (let i = 0; i < o.length; i++) {
    const b = o[i];
    if (b === 0x8e || b === 0x8f || b === 0x88 || b === 0x8d || b === 0x90 || b === 0xd5) mac++;
    else if (b === 0xe9 || b === 0xe8 || b === 0xe0 || b === 0xe7 || b === 0xea) win++;
  }
  return mac > win ? "macintosh" : "windows-1252";
}

/** Octets → texte (UTF-8, Mac Roman ou Windows-1252 : voir encodageDe). */
export function decoderTexte(octets: Uint8Array): string {
  return new TextDecoder(encodageDe(octets)).decode(octets).replace(/^\uFEFF/, "");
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

/** Une ligne CSV complète → cellules (guillemets, "" échappés, retours à la ligne dans une cellule). */
function cellulesDe(ligne: string, sep: string): string[] {
  const out: string[] = [];
  let cellule = "";
  let debut = 0;
  let dans = false;
  const n = ligne.length;
  for (let i = 0; i < n; i++) {
    const c = ligne[i];
    if (dans) {
      if (c === '"') {
        cellule += ligne.slice(debut, i);
        if (ligne[i + 1] === '"') {
          cellule += '"';
          i++;
        } else dans = false;
        debut = i + 1;
      }
    } else if (c === '"') {
      cellule += ligne.slice(debut, i);
      dans = true;
      debut = i + 1;
    } else if (c === sep) {
      out.push(cellule + ligne.slice(debut, i));
      cellule = "";
      debut = i + 1;
    }
  }
  out.push(cellule + ligne.slice(debut));
  return out;
}

/**
 * Parcourt un CSV ligne par ligne, morceau par morceau : seule la ligne en cours reste en mémoire.
 * Les lignes vides sont sautées ; `surLigne` peut renvoyer false pour arrêter.
 */
export function parcourirCsv(morceaux: Iterable<string>, surLigne: (cellules: string[]) => void | boolean): void {
  let sep: string | null = null;
  let reste = "";
  let arret = false;
  const emettre = (ligne: string) => {
    const cellules = cellulesDe(ligne, sep!);
    if (cellules.some((x) => x.trim() !== "") && surLigne(cellules) === false) arret = true;
  };
  const traiter = (texte: string, fin: boolean): string => {
    if (sep === null) {
      texte = texte.replace(/^\uFEFF/, "");
      if (!fin && !/[\r\n]/.test(texte)) return texte;
      sep = separateur(texte);
    }
    let debut = 0;
    let dans = false;
    const n = texte.length;
    for (let i = 0; i < n && !arret; i++) {
      const c = texte.charCodeAt(i);
      if (c === 34) dans = !dans;
      else if (!dans && (c === 10 || c === 13)) {
        if (i > debut) emettre(texte.slice(debut, i));
        debut = i + 1;
      }
    }
    if (arret) return "";
    if (fin) {
      if (debut < n) emettre(texte.slice(debut));
      return "";
    }
    return texte.slice(debut);
  };
  for (const m of morceaux) {
    reste = traiter(reste + m, false);
    if (arret) return;
  }
  traiter(reste, true);
}

/** CSV → lignes de cellules. */
export function lignesCsv(texte: string): string[][] {
  const out: string[][] = [];
  parcourirCsv([texte], (l) => void out.push(l));
  return out;
}

const cellule = (v: string) => `"${v.replace(/"/g, '""')}"`;

const GUILLEMET = 0x22;
const LF = 0x0a;
const CR = 0x0d;

/**
 * Lecteur de cellules sur les octets. Les caractères qui structurent le CSV (guillemet, séparateur,
 * fin de ligne) sont de l'ASCII dans les trois encodages : on découpe sans rien décoder, puis on ne
 * décode que les cellules gardées.
 */
function lecteurCellules(o: Uint8Array, encodage: ReturnType<typeof encodageDe>) {
  const decodeur = new TextDecoder(encodage);
  // Encodages à un octet : table des 256 caractères, sans appel au décodeur par cellule.
  const table = encodage === "utf-8" ? null : Array.from(decodeur.decode(Uint8Array.from({ length: 256 }, (_, i) => i)));
  return (debut: number, fin: number): string => {
    let guillemets = false;
    if (fin - debut >= 2 && o[debut] === GUILLEMET && o[fin - 1] === GUILLEMET) {
      debut++;
      fin--;
      guillemets = true;
    }
    let v: string;
    if (table) {
      v = "";
      for (let i = debut; i < fin; i++) v += table[o[i]];
    } else v = decodeur.decode(o.subarray(debut, fin));
    return guillemets && v.includes('""') ? v.replace(/""/g, '"') : v;
  };
}

/** Une cellule non vide (autre chose que des espaces et des guillemets). */
function nonVide(o: Uint8Array, debut: number, fin: number): boolean {
  for (let i = debut; i < fin; i++) if (o[i] !== 0x20 && o[i] !== GUILLEMET && o[i] !== 0x09) return true;
  return false;
}

/**
 * Ne garde que les colonnes lues par le Hub (CSV séparé par des virgules, toutes cellules entre
 * guillemets), plus « zones_photos » : la zone de chaque photo (files.N.URL non vide → files.N.BodyPart,
 * « ? » si non précisée). Une extraction sans aucune de ces colonnes est renvoyée telle quelle.
 *
 * Lue sur les octets : l'extraction complète (571 colonnes, 20 Mo et plus) n'est jamais décodée en
 * entier, ce qui tient dans la mémoire et le temps de calcul d'une Edge Function.
 */
export function reduireExpertises(source: string | Uint8Array): string {
  const o = typeof source === "string" ? new TextEncoder().encode(source) : source;
  const n = o.length;
  const lire = lecteurCellules(o, encodageDe(o));
  let i = n >= 3 && o[0] === 0xef && o[1] === 0xbb && o[2] === 0xbf ? 3 : 0;

  // Séparateur : le plus fréquent de la première ligne, hors guillemets.
  const compte = new Map<number, number>([[0x3b, 0], [0x2c, 0], [0x09, 0], [0x7c, 0]]);
  for (let k = i, dans = false; k < n && (dans || (o[k] !== LF && o[k] !== CR)); k++) {
    if (o[k] === GUILLEMET) dans = !dans;
    else if (!dans && compte.has(o[k])) compte.set(o[k], compte.get(o[k])! + 1);
  }
  const [sep, nb] = [...compte].sort((a, b) => b[1] - a[1])[0];
  const SEP = nb > 0 ? sep : 0x2c;

  // Bornes des cellules de la ligne en cours (réutilisées d'une ligne à l'autre).
  let debuts = new Int32Array(1024);
  let fins = new Int32Array(1024);
  let nbCellules = 0;
  const ajouter = (d: number, f: number) => {
    if (nbCellules === debuts.length) {
      const d2 = new Int32Array(debuts.length * 2);
      const f2 = new Int32Array(fins.length * 2);
      d2.set(debuts);
      f2.set(fins);
      debuts = d2;
      fins = f2;
    }
    debuts[nbCellules] = d;
    fins[nbCellules++] = f;
  };
  const cel = (k: number) => (k < nbCellules ? lire(debuts[k], fins[k]) : "");
  const plein = (k: number) => k < nbCellules && nonVide(o, debuts[k], fins[k]);

  const sortie: string[] = [];
  let garder: number[] | null = null;
  const photos: [number, number][] = [];

  const finDeLigne = (): boolean => {
    let vide = true;
    for (let k = 0; k < nbCellules && vide; k++) if (nonVide(o, debuts[k], fins[k])) vide = false;
    if (vide) return true;
    if (!garder) {
      const entete = Array.from({ length: nbCellules }, (_, k) => normaliserEntete(cel(k)));
      garder = entete.flatMap((c, k) => (c in COLONNES_EXPERTISES && c !== "zones photos" ? [k] : []));
      if (!garder.length) return false;
      // files.N.URL → files.N.BodyPart
      entete.forEach((c, k) => {
        const m = /^files (\d+) url$/.exec(c);
        if (m) photos.push([k, entete.indexOf(`files ${m[1]} bodypart`)]);
      });
      sortie.push([...garder.map((k) => cellule(cel(k))), ...(photos.length ? [cellule("zones_photos")] : [])].join(","));
      return true;
    }
    const cellules = garder.map((k) => cellule(cel(k)));
    if (photos.length) {
      const zones: string[] = [];
      for (const [u, b] of photos) if (plein(u)) zones.push((b >= 0 && cel(b).trim()) || "?");
      cellules.push(cellule(zones.join("|")));
    }
    sortie.push(cellules.join(","));
    return true;
  };

  let debut = i;
  let dans = false;
  for (; i < n; i++) {
    const c = o[i];
    if (c === GUILLEMET) dans = !dans;
    else if (dans) continue;
    else if (c === SEP) {
      ajouter(debut, i);
      debut = i + 1;
    } else if (c === LF || c === CR) {
      ajouter(debut, i);
      if (!finDeLigne()) break;
      nbCellules = 0;
      if (c === CR && o[i + 1] === LF) i++;
      debut = i + 1;
    }
  }
  if (i >= n && (debut < n || nbCellules)) {
    ajouter(debut, n);
    finDeLigne();
  }
  if (!garder || !(garder as number[]).length) return typeof source === "string" ? source : decoderTexte(source);
  return sortie.join("\n");
}

/** En-tête de la colonne calculée ajoutée au CSV téléchargé. */
export const ENTETE_NOMBRE_PHOTOS = "Nombre de photos";

/**
 * Le fichier exact de l'extraction, plus une dernière colonne « Nombre de photos » : le nombre de
 * cellules files.N.URL non vides du dossier. Rien d'autre ne change (octets, encodage, fins de ligne).
 * Renvoie des morceaux (sous-tableaux du fichier, sans copie) à assembler en Blob.
 * Sans colonne files.N.URL, le fichier est renvoyé tel quel.
 */
export function ajouterNombrePhotos(o: Uint8Array): Uint8Array[] {
  const n = o.length;
  const lire = lecteurCellules(o, encodageDe(o));
  let i = n >= 3 && o[0] === 0xef && o[1] === 0xbb && o[2] === 0xbf ? 3 : 0;
  const compte = new Map<number, number>([[0x3b, 0], [0x2c, 0], [0x09, 0], [0x7c, 0]]);
  for (let k = i, dans = false; k < n && (dans || (o[k] !== LF && o[k] !== CR)); k++) {
    if (o[k] === GUILLEMET) dans = !dans;
    else if (!dans && compte.has(o[k])) compte.set(o[k], compte.get(o[k])! + 1);
  }
  const [sep, nb] = [...compte].sort((a, b) => b[1] - a[1])[0];
  const SEP = nb > 0 ? sep : 0x2c;
  const ascii = (t: string) => new TextEncoder().encode(t);

  const debuts: number[] = [];
  const fins: number[] = [];
  let urls: number[] | null = null;
  const morceaux: Uint8Array[] = [];
  let debutLigne = 0;

  /** Fin d'une ligne (avant son retour à la ligne, en `fin`) : ajoute la cellule calculée. */
  const finDeLigne = (fin: number) => {
    morceaux.push(o.subarray(debutLigne, fin));
    let vide = true;
    for (let k = 0; k < debuts.length && vide; k++) if (nonVide(o, debuts[k], fins[k])) vide = false;
    if (!vide) {
      if (!urls) {
        const entete = debuts.map((d, k) => normaliserEntete(lire(d, fins[k])));
        urls = entete.flatMap((c, k) => (/^files \d+ url$/.test(c) ? [k] : []));
        const guillemets = o[debuts[0]] === GUILLEMET;
        morceaux.push(ascii(`${String.fromCharCode(SEP)}${guillemets ? `"${ENTETE_NOMBRE_PHOTOS}"` : ENTETE_NOMBRE_PHOTOS}`));
      } else {
        let photos = 0;
        for (const k of urls) if (k < debuts.length && nonVide(o, debuts[k], fins[k])) photos++;
        morceaux.push(ascii(`${String.fromCharCode(SEP)}${photos}`));
      }
    }
    debuts.length = 0;
    fins.length = 0;
  };

  let debut = i;
  let dans = false;
  for (; i < n; i++) {
    const c = o[i];
    if (c === GUILLEMET) dans = !dans;
    else if (dans) continue;
    else if (c === SEP) {
      debuts.push(debut);
      fins.push(i);
      debut = i + 1;
    } else if (c === LF || c === CR) {
      debuts.push(debut);
      fins.push(i);
      finDeLigne(i);
      const finRetour = c === CR && o[i + 1] === LF ? i + 2 : i + 1;
      morceaux.push(o.subarray(i, finRetour));
      i = finRetour - 1;
      debut = debutLigne = finRetour;
    }
  }
  if (debutLigne < n) {
    debuts.push(debut);
    fins.push(n);
    finDeLigne(n);
  }
  return urls && (urls as number[]).length ? morceaux : [o];
}
