// Étape « Formation » : une vidéo (dont le visionnage réel est vérifié) et des PDF à ouvrir.
//
// Vérification de la vidéo : on compte les secondes réellement lues (lecture normale, sans
// avance rapide : on ne peut pas sauter au-delà de ce qui a déjà été vu). La couverture (%)
// part au serveur par paliers ; la vidéo est validée à FORMATION.couvertureMin %.

import { useEffect, useRef, useState } from "react";
import { Check, FileText, PlayCircle } from "lucide-react";
import { toast } from "sonner";
import { FORMATION, formationEnLigne } from "../../../supabase/functions/_shared/formation-contenu";
import type { ReqInscription } from "../../admin/req/types";
import { portalRepo } from "../lib/repo";
import { cn } from "@/lib/utils";
import Carte from "../components/Carte";

const PALIER = 10; // envoi de la progression tous les 10 %

function Video({ dejaVue, couvertureInitiale, onVue }: { dejaVue: boolean; couvertureInitiale: number; onVue: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const vues = useRef<Set<number>>(new Set());
  const derniere = useRef(0);
  const maxVu = useRef(0);
  const envoye = useRef(Math.floor(couvertureInitiale / PALIER) * PALIER);
  const [couverture, setCouverture] = useState(couvertureInitiale);
  const [vue, setVue] = useState(dejaVue);

  const envoyer = (c: number) => {
    void portalRepo.formation({ element: "video", couverture: c }).catch((e) => console.error(e));
  };

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const maj = () => {
      const t = v.currentTime;
      // Lecture normale : on compte la seconde ; un saut (> 2 s) ne compte pas.
      if (t - derniere.current >= 0 && t - derniere.current <= 2) {
        for (let s = Math.floor(derniere.current); s <= Math.floor(t); s++) vues.current.add(s);
        maxVu.current = Math.max(maxVu.current, t);
      }
      derniere.current = t;
      if (!v.duration || !Number.isFinite(v.duration)) return;
      const c = Math.min(100, Math.round((vues.current.size / Math.ceil(v.duration)) * 100));
      setCouverture((x) => Math.max(x, c));
      if (c >= envoye.current + PALIER || (c >= FORMATION.couvertureMin && envoye.current < FORMATION.couvertureMin)) {
        envoye.current = c;
        envoyer(c);
      }
      if (c >= FORMATION.couvertureMin && !vue) {
        setVue(true);
        onVue();
      }
    };
    // Pas d'avance rapide au-delà de ce qui a été vu (tant que la vidéo n'est pas validée).
    const surSaut = () => {
      if (!vue && v.currentTime > maxVu.current + 1) v.currentTime = maxVu.current;
      derniere.current = v.currentTime;
    };
    v.addEventListener("timeupdate", maj);
    v.addEventListener("seeking", surSaut);
    return () => {
      v.removeEventListener("timeupdate", maj);
      v.removeEventListener("seeking", surSaut);
    };
  }, [vue, onVue]);

  return (
    <div className="mt-3">
      <video ref={ref} src={FORMATION.video.url} controls controlsList="nodownload noplaybackrate" playsInline className="w-full rounded-xl bg-black" />
      <div className="mt-2 flex items-center gap-2 text-[12.5px]">
        <PlayCircle className={cn("size-4", vue ? "text-emerald-600" : "text-muted-foreground")} />
        {vue ? (
          <span className="font-semibold text-emerald-700">Vidéo vue</span>
        ) : (
          <span className="text-muted-foreground">
            Vue à {couverture} % — à regarder en entier (au moins {FORMATION.couvertureMin} %), sans avance rapide.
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
