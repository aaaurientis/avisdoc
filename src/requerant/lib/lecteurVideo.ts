// Lecteurs vidéo de la formation : MP4 (balise <video>) ou YouTube (API IFrame), derrière
// une même interface pour le suivi du visionnage réel.

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Identifiant YouTube d'une URL (youtu.be/…, youtube.com/watch?v=…, /embed/…, /shorts/…), sinon null. */
export function idYoutube(url: string): string | null {
  try {
    const u = new URL(url);
    const hote = u.hostname.replace(/^www\.|^m\./, "");
    if (hote === "youtu.be") return u.pathname.slice(1).split("/")[0] || null;
    if (hote === "youtube.com" || hote === "youtube-nocookie.com") {
      if (u.searchParams.get("v")) return u.searchParams.get("v");
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{6,})/);
      return m ? m[1] : null;
    }
  } catch { /* URL invalide */ }
  return null;
}

let apiYoutube: Promise<any> | null = null;
/** Charge l'API IFrame YouTube une seule fois. */
export function chargerApiYoutube(): Promise<any> {
  const w = window as any;
  if (w.YT?.Player) return Promise.resolve(w.YT);
  if (apiYoutube) return apiYoutube;
  apiYoutube = new Promise((resolve, reject) => {
    const precedent = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => { precedent?.(); resolve(w.YT); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    s.onerror = () => { apiYoutube = null; reject(new Error("Lecteur YouTube indisponible.")); };
    document.head.appendChild(s);
  });
  return apiYoutube;
}

// ── Secondes vues, gardées dans le navigateur (reprise après rechargement) ──────────────
// Format compact : intervalles [début, fin] de secondes vues.

export function enIntervalles(secondes: Set<number>): [number, number][] {
  const tri = [...secondes].sort((a, b) => a - b);
  const r: [number, number][] = [];
  for (const s of tri) {
    const dernier = r[r.length - 1];
    if (dernier && s === dernier[1] + 1) dernier[1] = s;
    else r.push([s, s]);
  }
  return r;
}

export function depuisIntervalles(iv: unknown): Set<number> {
  const s = new Set<number>();
  if (!Array.isArray(iv)) return s;
  for (const x of iv) {
    if (!Array.isArray(x) || x.length !== 2) continue;
    const [a, b] = x.map(Number);
    if (!Number.isInteger(a) || !Number.isInteger(b) || b < a || b - a > 100_000) continue;
    for (let k = a; k <= b; k++) s.add(k);
  }
  return s;
}

export function lireProgression(cle: string): Set<number> {
  try { return depuisIntervalles(JSON.parse(localStorage.getItem(cle) ?? "[]")); } catch { return new Set(); }
}

export function ecrireProgression(cle: string, secondes: Set<number>) {
  try { localStorage.setItem(cle, JSON.stringify(enIntervalles(secondes))); } catch { /* stockage indisponible */ }
}
