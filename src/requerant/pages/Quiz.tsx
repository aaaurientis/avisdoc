// Étape « Quiz » : questions fixes, correction côté serveur, score minimum pour réussir.

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { formationEnLigne } from "../../../supabase/functions/_shared/formation-contenu";
import type { ReqInscription } from "../../admin/req/types";
import { portalRepo, type QuizEtat, type QuizResultat } from "../lib/repo";
import { cn } from "@/lib/utils";
import Carte from "../components/Carte";

export default function Quiz({ i, onChange }: { i: ReqInscription; onChange: () => void }) {
  const [etat, setEtat] = useState<QuizEtat | null>(null);
  const [reponses, setReponses] = useState<Record<string, number | number[]>>({});
  const [resultat, setResultat] = useState<QuizResultat | null>(null);
  const [busy, setBusy] = useState(false);
  const [ouvert, setOuvert] = useState(false);

  useEffect(() => {
    void portalRepo.quiz().then(setEtat).catch((e) => console.error(e));
  }, [i.quizReussiLe]);

  if (!etat) return null;
  if (!etat.enLigne) {
    return (
      <Carte titre="Quiz">
        <p className="mt-2 text-[13.5px] text-muted-foreground">Le quiz sera bientôt disponible ici.</p>
      </Carte>
    );
  }

  const reussi = !!i.quizReussiLe;
  const bloque = formationEnLigne() && !i.formationTermineeLe;
  const complet = etat.questions.every((q) => {
    const r = reponses[q.id];
    return Array.isArray(r) ? r.length > 0 : r !== undefined;
  });
  const coche = (id: string, k: number) => {
    const r = reponses[id];
    return Array.isArray(r) ? r.includes(k) : r === k;
  };
  const basculer = (id: string, k: number, multiple: boolean) =>
    setReponses((prev) => {
      if (!multiple) return { ...prev, [id]: k };
      const actuel = Array.isArray(prev[id]) ? (prev[id] as number[]) : [];
      return { ...prev, [id]: actuel.includes(k) ? actuel.filter((x) => x !== k) : [...actuel, k] };
    });

  const soumettre = async () => {
    setBusy(true);
    try {
      const r = await portalRepo.soumettreQuiz(reponses);
      setResultat(r);
      if (r.reussi) {
        toast.success("Quiz réussi !");
        setOuvert(false);
        onChange();
      } else toast.error(`Score insuffisant : ${r.score}/${r.total}.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "L'envoi a échoué.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Carte titre="Quiz" fait={reussi}>
      {reussi ? (
        <p className="mt-2 text-[13.5px] text-emerald-700">
          Réussi{i.quizScore != null && i.quizTotal ? ` — ${i.quizScore}/${i.quizTotal}` : ""}.
        </p>
      ) : bloque ? (
        <p className="mt-2 text-[13.5px] text-muted-foreground">Terminez d'abord la formation (vidéo et documents).</p>
      ) : !ouvert ? (
        <div className="mt-2">
          <p className="text-[13.5px] text-muted-foreground">
            {etat.questions.length} questions · {etat.seuilPourcent} % de bonnes réponses pour réussir.
            {etat.tentatives > 0 && ` ${etat.tentatives} tentative${etat.tentatives > 1 ? "s" : ""}, meilleur score ${etat.score}/${etat.total}.`}
          </p>
          {resultat && !resultat.reussi && (
            <p className="mt-1 text-[13px] text-avisdoc-coral">Dernier essai : {resultat.score}/{resultat.total}. Vous pouvez recommencer.</p>
          )}
          <button type="button" onClick={() => { setReponses({}); setOuvert(true); }} className="mt-3 w-full rounded-full bg-avisdoc-teal px-5 py-3 text-[14px] font-bold text-white">
            {etat.tentatives > 0 ? "Recommencer le quiz" : "Commencer le quiz"}
          </button>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-4">
          {etat.questions.map((q, n) => (
            <fieldset key={q.id}>
              <legend className="text-[14px] font-semibold text-avisdoc-ink">{n + 1}. {q.question}</legend>
              {q.multiple && <p className="mt-0.5 text-[12px] text-muted-foreground">Plusieurs réponses possibles.</p>}
              <div className="mt-2 flex flex-col gap-1.5">
                {q.choix.map((c, k) => (
                  <label key={k} className={cn("flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2.5 text-[13.5px]", coche(q.id, k) ? "border-avisdoc-teal bg-avisdoc-teal/5" : "border-border")}>
                    <input type={q.multiple ? "checkbox" : "radio"} name={q.id} checked={coche(q.id, k)} onChange={() => basculer(q.id, k, q.multiple)} className="mt-0.5" />
                    <span>{c}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <button type="button" onClick={() => void soumettre()} disabled={busy || !complet} className="rounded-full bg-avisdoc-ink px-5 py-3 text-[14px] font-bold text-white disabled:opacity-40">
            {busy ? "Correction…" : "Valider mes réponses"}
          </button>
        </div>
      )}
    </Carte>
  );
}
