// Étape « Formation » : une vidéo (dont le visionnage réel est vérifié) et des PDF à ouvrir.
//
// Vérification de la vidéo (MP4 ou YouTube) : on compte les secondes réellement lues (lecture
// normale, sans avance rapide : on ne peut pas sauter au-delà de ce qui a déjà été vu ; vitesse
// remise à 1 sur YouTube). Les secondes vues sont gardées dans le navigateur pour reprendre. La couverture (%)
// part au serveur par paliers ; la vidéo est validée à FORMATION.couvertureMin %.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from "react";
import { chargerApiYoutube, ecrireProgression, idYoutube, lireProgression } from "../lib/lecteurVideo";
import { Check, FileText, PlayCircle } from "lucide-react";
import { toast } from "sonner";
import { FORMATION, formationEnLigne } from "../../../supabase/functions/_shared/formation-contenu";
import type { ReqInscription } from "../../admin/req/types";
import { portalRepo } from "../lib/repo";
import { cn } from "@/lib/utils";
import Carte from "../components/Carte";

const PALIER = 10; // envoi de la progression tous les 10 %
const POLL_MS = 500;

/** Interface commune aux lecteurs (MP4 ou YouTube). */
interface Lecteur {
  temps(): number;
  duree(): number;
  allerA(t: number): void;
}

function Video({ inscriptionId, dejaVue, couvertureInitiale, onVue }: {
  inscriptionId: string;
  dejaVue: boolean;
  couvertureInitiale: number;
  onVue: () => void;
}) {
  const url = FORMATION.video.url;
  const youtube = idYoutube(url);
  const cle = `avisdoc.formation.${inscriptionId}.${youtube ?? url}`;
  const refVideo = useRef<HTMLVideoElement>(null);
  const refYt = useRef<HTMLDivElement>(null);
  const lecteur = useRef<Lecteur | null>(null);
  // Secondes réellement vues (reprises du navigateur si la page a été rechargée).
  const vues = useRef<Set<number>>(lireProgression(cle));
  const derniere = useRef(0);
  const maxVu = useRef(vues.current.size ? Math.max(...vues.current) : 0);
  const envoye = useRef(Math.floor(couvertureInitiale / PALIER) * PALIER);
  const [couverture, setCouverture] = useState(couvertureInitiale);
  const [vue, setVue] = useState(dejaVue);
  const [erreur, setErreur] = useState<string | null>(null);
  const vueRef = useRef(vue);
  vueRef.current = vue;
  const onVueRef = useRef(onVue);
  onVueRef.current = onVue;

  // Un relevé de position : compte les secondes lues normalement, bloque l'avance rapide.
  const releve = useCallback(() => {
    const l = lecteur.current;
    if (!l) return;
    const t = l.temps();
    const d = l.duree();
    if (!vueRef.current && t > maxVu.current + 2) {
      // Saut au-delà de ce qui a déjà été vu : retour au dernier point vu.
      l.allerA(maxVu.current);
      derniere.current = maxVu.current;
      return;
    }
    const ecart = t - derniere.current;
    if (ecart >= 0 && ecart <= 2) {
      for (let s = Math.floor(derniere.current); s <= Math.floor(t); s++) vues.current.add(s);
      maxVu.current = Math.max(maxVu.current, t);
    }
    derniere.current = t;
    if (!d || !Number.isFinite(d)) return;
    const c = Math.min(100, Math.round((vues.current.size / Math.ceil(d)) * 100));
    setCouverture((x) => Math.max(x, c));
    if (c >= envoye.current + PALIER || (c >= FORMATION.couvertureMin && envoye.current < FORMATION.couvertureMin)) {
      envoye.current = c;
      ecrireProgression(cle, vues.current);
      void portalRepo.formation({ element: "video", couverture: c }).catch((e) => console.error(e));
    }
    if (c >= FORMATION.couvertureMin && !vueRef.current) {
      setVue(true);
      onVueRef.current();
    }
  }, [cle]);

  // Sauvegarde locale régulière (reprise si la page est fermée).
  useEffect(() => {
    const secondes = vues.current;
    const id = window.setInterval(() => ecrireProgression(cle, secondes), 5000);
    return () => { window.clearInterval(id); ecrireProgression(cle, secondes); };
  }, [cle]);

  // MP4 : balise <video>.
  useEffect(() => {
    if (youtube) return;
    const v = refVideo.current;
    if (!v) return;
    lecteur.current = { temps: () => v.currentTime, duree: () => v.duration, allerA: (t) => { v.currentTime = t; } };
    const surSaut = () => {
      if (!vueRef.current && v.currentTime > maxVu.current + 1) v.currentTime = maxVu.current;
      derniere.current = v.currentTime;
    };
    v.addEventListener("timeupdate", releve);
    v.addEventListener("seeking", surSaut);
    return () => {
      v.removeEventListener("timeupdate", releve);
      v.removeEventListener("seeking", surSaut);
    };
  }, [youtube, releve]);

  // YouTube : API IFrame, position relevée toutes les 500 ms pendant la lecture.
  useEffect(() => {
    if (!youtube || !refYt.current) return;
    let player: any = null;
    let poll: number | undefined;
    let annule = false;
    const cible = document.createElement("div");
    refYt.current.appendChild(cible);
    chargerApiYoutube()
      .then((YT) => {
        if (annule) return;
        player = new YT.Player(cible, {
          videoId: youtube,
          width: "100%",
          height: "100%",
          playerVars: { rel: 0, modestbranding: 1, playsinline: 1, disablekb: vueRef.current ? 0 : 1, start: Math.floor(maxVu.current) },
          events: {
            onReady: () => {
              lecteur.current = {
                temps: () => player.getCurrentTime?.() ?? 0,
                duree: () => player.getDuration?.() ?? 0,
                allerA: (t: number) => player.seekTo?.(t, true),
              };
              derniere.current = Math.floor(maxVu.current);
            },
            onStateChange: (e: any) => {
              window.clearInterval(poll);
              if (e.data === YT.PlayerState.PLAYING) poll = window.setInterval(releve, POLL_MS);
              else releve();
            },
            // Lecture accélérée : remise à la vitesse normale tant que la vidéo n'est pas validée.
            onPlaybackRateChange: (e: any) => {
              if (!vueRef.current && e.data > 1) player.setPlaybackRate(1);
            },
          },
        });
      })
      .catch((e) => setErreur(e instanceof Error ? e.message : String(e)));
    return () => {
      annule = true;
      window.clearInterval(poll);
      try { player?.destroy?.(); } catch { /* déjà détruit */ }
      cible.remove();
      lecteur.current = null;
    };
  }, [youtube, releve]);

  return (
    <div className="mt-3">
      {youtube ? (
        <div ref={refYt} className="aspect-video w-full overflow-hidden rounded-xl bg-black [&_iframe]:size-full" />
      ) : (
        <video ref={refVideo} src={url} controls controlsList="nodownload noplaybackrate" playsInline className="w-full rounded-xl bg-black" />
      )}
      {erreur && <p className="mt-2 text-[12.5px] text-avisdoc-coral">{erreur} Rechargez la page.</p>}
      <div className="mt-2 flex items-center gap-2 text-[12.5px]">
        <PlayCircle className={cn("size-4", vue ? "text-emerald-600" : "text-muted-foreground")} />
        {vue ? (
          <span className="font-semibold text-emerald-700">Vidéo vue</span>
        ) : (
          <span className="text-muted-foreground">
            Vue à {couverture} % — à regarder en entier (au moins {FORMATION.couvertureMin} %), sans avance rapide.
            {" "}Vous pouvez faire une pause et reprendre plus tard sur cet appareil.
          </span>
        )}
      </div>
      {!vue && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-avisdoc-teal transition-[width]" style={{ width: `${couverture}%` }} />
        </div>
      )}
    </div>
  );
}

export default function Formation({ i, onChange }: { i: ReqInscription; onChange: () => void }) {
  const [pdfsVus, setPdfsVus] = useState<Record<string, string>>(i.formationPdfsVus ?? {});
  const terminee = !!i.formationTermineeLe;

  if (!formationEnLigne()) {
    return (
      <Carte titre="Formation">
        <p className="mt-2 text-[13.5px] text-muted-foreground">La formation sera bientôt disponible ici (vidéo et documents).</p>
      </Carte>
    );
  }

  const ouvrirPdf = (id: string, url: string) => {
    window.open(url, "_blank", "noopener");
    if (pdfsVus[id]) return;
    setPdfsVus((x) => ({ ...x, [id]: new Date().toISOString() }));
    void portalRepo
      .formation({ element: "pdf", id })
      .then((r) => r.terminee && !terminee && (toast.success("Formation terminée !"), onChange()))
      .catch((e) => console.error(e));
  };

  return (
    <Carte titre="Formation" fait={terminee}>
      <p className="mt-1 text-[13.5px] text-muted-foreground">
        Regardez la vidéo en entier et ouvrez chaque document. Le quiz se débloque ensuite.
      </p>
      <div className="mt-2 text-[14px] font-semibold text-avisdoc-ink">{FORMATION.video.titre}</div>
      <Video
        inscriptionId={i.id}
        dejaVue={!!i.formationVideoVueLe}
        couvertureInitiale={i.formationVideoCouverture ?? 0}
        onVue={() => {
          void portalRepo.formation({ element: "video", couverture: 100 }).then(() => onChange()).catch(() => undefined);
        }}
      />
      {FORMATION.pdfs.length > 0 && (
        <div className="mt-4 flex flex-col gap-2">
          {FORMATION.pdfs.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => ouvrirPdf(p.id, p.url)}
              className="flex items-center gap-2 rounded-xl border border-border px-4 py-3 text-left text-[13.5px] font-semibold text-avisdoc-ink transition-colors hover:border-avisdoc-teal"
            >
              <FileText className="size-4 shrink-0 text-avisdoc-teal" />
              <span className="flex-1">{p.titre}</span>
              {pdfsVus[p.id] ? <Check className="size-4 text-emerald-600" /> : <span className="text-[12px] font-normal text-muted-foreground">à ouvrir</span>}
            </button>
          ))}
        </div>
      )}
    </Carte>
  );
}
