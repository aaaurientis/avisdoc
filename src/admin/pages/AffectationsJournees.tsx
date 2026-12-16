// Admin › Affectations des journées — corriger les requérants et les experts d'une journée, ce qui
// rattache automatiquement ses expertises (requérant + jour d'envoi + expert).
//
// 1. Propositions : journées passées pour lesquelles beaucoup d'expertises non attribuées, envoyées
//    le jour même pour des patients du département, viennent des mêmes requérants / experts.
// 2. Corrections enregistrées : modifier ou retirer.
// 3. Toutes les journées : en chercher une et la corriger.

import { useMemo, useState } from "react";
import { Check, Loader2, Search, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Card, PageHeader, SectionLabel } from "../components/ui";
import CorrectionJourneeModal from "../components/CorrectionJourneeModal";
import NomPro from "../components/NomPro";
import { useAuth } from "../auth/AuthContext";
import { corrigerJournee, useCorrections, useExpertises, useJournees } from "../data/journeesStore";
import { cleJournee } from "../lib/expertises";
import { cleP, MIN_PAR_REQUERANT, MIN_PROPOSITION, propositions, type Proposition } from "../lib/correctionsJournees";
import { aujourdhuiISO, type JourneeDepistage } from "../lib/journees";
import { cn } from "@/lib/utils";

const jour = (iso: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "—");
const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function AffectationsJournees() {
  const { extraction, statut } = useJournees();
  const { expertises, index, statut: statutExp } = useExpertises();
  const corrections = useCorrections();
  const [ouverte, setOuverte] = useState<{ j: JourneeDepistage; initiale?: { requerants: string[]; requis: string[] } } | null>(null);

  const journees = useMemo(() => extraction?.journees ?? [], [extraction]);
  const parCle = useMemo(() => new Map(journees.map((j) => [cleJournee(j), j])), [journees]);
  const pret = statut === "pret" && statutExp === "pret";
  const props = useMemo(() => (pret ? propositions(journees, expertises, index, corrections, aujourdhuiISO()) : []), [pret, journees, expertises, index, corrections]);

  return (
    <div>
      <PageHeader
        title="Affectations des journées"
        subtitle="Choisir les requérants et les experts d'une journée : ses expertises (envoyées ce jour-là par ces requérants, rendues par ces experts) lui sont rattachées automatiquement."
      />
      {!pret ? (
        <Card className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Lecture des journées et des expertises…
        </Card>
      ) : (
        <>
          <Propositions props={props} ouvrir={(p) => setOuverte({ j: p.j, initiale: { requerants: p.requerants.map((r) => r.cle), requis: p.requis.map((r) => r.cle) } })} />
          <Corrections parCle={parCle} ouvrir={(j) => setOuverte({ j })} />
          <Journees journees={journees} ouvrir={(j) => setOuverte({ j })} />
        </>
      )}
      {ouverte && <CorrectionJourneeModal key={cleJournee(ouverte.j)} j={ouverte.j} initiale={ouverte.initiale} onClose={() => setOuverte(null)} />}
    </div>
  );
}

function Propositions({ props, ouvrir }: { props: Proposition[]; ouvrir: (p: Proposition) => void }) {
  const { user } = useAuth();
  const [occupe, setOccupe] = useState<string | null>(null);
  const [tous, setTous] = useState(false);
  const appliquer = async (p: Proposition) => {
    const cle = cleJournee(p.j);
    setOccupe(cle);
    try {
      await corrigerJournee({
        journee_cle: cle,
        date: p.j.date,
        client: p.j.client,
        lieu: p.j.lieu,
        requerants: p.requerants.map((r) => r.cle),
        requis: p.requis.map((r) => r.cle),
        note: "Proposition acceptée",
        modifie_par: user?.email ?? null,
      });
      toast.success(`${p.j.client} du ${jour(p.j.date)} : ${p.expertises.length} expertises rattachées.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setOccupe(null);
    }
  };
  const visibles = tous ? props : props.slice(0, 10);
  return (
    <Card className="mb-6 overflow-hidden">
      <div className="border-b border-border px-5 py-3.5">
        <SectionLabel>Propositions de correction · {props.length}</SectionLabel>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          Journées passées avec au moins {MIN_PROPOSITION} expertises non attribuées, envoyées le jour même pour des patients du département, par des requérants qui en comptent au moins {MIN_PAR_REQUERANT}.
          À vérifier avant d'appliquer, surtout quand plusieurs journées ont lieu le même jour dans le département.
        </p>
      </div>
      {!props.length ? (
        <p className="px-5 py-4 text-[13px] text-muted-foreground">Aucune proposition : les expertises non attribuées ne se regroupent sur aucune journée.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-[13px]">
            <thead>
              <tr className="text-[11.5px] text-muted-foreground">
                <th className="px-5 py-2.5 font-semibold">Journée</th>
                <th className="px-3 py-2.5 font-semibold">Requérants proposés</th>
                <th className="px-3 py-2.5 font-semibold">Experts proposés</th>
                <th className="px-3 py-2.5 text-right font-semibold">Expertises</th>
                <th className="px-5 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {visibles.map((p) => {
                const cle = cleJournee(p.j);
                return (
                  <tr key={cle} className="border-t border-border align-top">
                    <td className="px-5 py-2.5">
                      <div className="font-semibold text-avisdoc-ink">{p.j.client || "(sans client)"}</div>
                      <div className="text-[11.5px] text-muted-foreground">
                        {jour(p.j.date)} · {p.j.lieu}
                        {p.departement ? ` (${p.departement})` : ""}
                      </div>
                      {p.concurrentes > 0 && (
                        <div className="mt-0.5 text-[11.5px] font-semibold text-amber-700">
                          {p.concurrentes} autre{p.concurrentes > 1 ? "s" : ""} journée{p.concurrentes > 1 ? "s" : ""} ce jour-là dans le département
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {p.requerants.map((r) => (
                        <div key={r.cle}>
                          <NomPro nom={r.nom} /> <span className="text-muted-foreground">· {r.expertises}</span>
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-2.5">
                      {p.requis.map((r) => (
                        <div key={r.cle}>
                          <NomPro nom={r.nom} /> <span className="text-muted-foreground">· {r.expertises}</span>
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-avisdoc-ink">{p.expertises.length}</td>
                    <td className="whitespace-nowrap px-5 py-2.5 text-right">
                      <button type="button" onClick={() => ouvrir(p)} className="mr-1.5 rounded-full border border-border px-3 py-1 text-[12.5px] font-semibold text-avisdoc-ink hover:border-avisdoc-ink">
                        Examiner
                      </button>
                      <button
                        type="button"
                        onClick={() => void appliquer(p)}
                        disabled={occupe !== null}
                        className="inline-flex items-center gap-1.5 rounded-full bg-avisdoc-ink px-3 py-1 text-[12.5px] font-semibold text-white disabled:opacity-50"
                      >
                        {occupe === cle ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />} Appliquer
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {props.length > visibles.length && (
            <div className="border-t border-border px-5 py-2.5">
              <button type="button" onClick={() => setTous(true)} className="text-[12.5px] font-semibold text-avisdoc-ink hover:underline">
                Voir les {props.length} propositions
              </button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function Corrections({ parCle, ouvrir }: { parCle: Map<string, JourneeDepistage>; ouvrir: (j: JourneeDepistage) => void }) {
  const corrections = useCorrections();
  const { index } = useExpertises();
  return (
    <Card className="mb-6 overflow-hidden">
      <div className="border-b border-border px-5 py-3.5">
        <SectionLabel>Corrections enregistrées · {corrections.length}</SectionLabel>
      </div>
      {!corrections.length ? (
        <p className="px-5 py-4 text-[13px] text-muted-foreground">Aucune correction pour l'instant.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-[13px]">
            <thead>
              <tr className="text-[11.5px] text-muted-foreground">
                <th className="px-5 py-2.5 font-semibold">Journée</th>
                <th className="px-3 py-2.5 text-right font-semibold">Requérants</th>
                <th className="px-3 py-2.5 text-right font-semibold">Experts</th>
                <th className="px-3 py-2.5 text-right font-semibold">Expertises</th>
                <th className="px-3 py-2.5 font-semibold">Par</th>
                <th className="px-5 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {corrections.map((c) => {
                const j = parCle.get(c.journee_cle);
                return (
                  <tr key={c.journee_cle} className="border-t border-border">
                    <td className="px-5 py-2.5">
                      <div className="font-semibold text-avisdoc-ink">{c.client || "(sans client)"}</div>
                      <div className="text-[11.5px] text-muted-foreground">
                        {jour(c.date)} · {c.lieu}
                        {c.note ? ` · ${c.note}` : ""}
                      </div>
                      {!j && <div className="text-[11.5px] font-semibold text-amber-700">Journée absente de l'extraction affichée : correction sans effet.</div>}
                    </td>
                    <td className="px-3 py-2.5 text-right text-avisdoc-ink">{c.requerants.length}</td>
                    <td className="px-3 py-2.5 text-right text-avisdoc-ink">{c.requis.length || "tous"}</td>
                    <td className="px-3 py-2.5 text-right text-avisdoc-ink">{j ? (index.get(c.journee_cle)?.length ?? 0) : "—"}</td>
                    <td className="px-3 py-2.5 text-[12px] text-muted-foreground">
                      {c.modifie_par ?? "—"}
                      {c.updated_at ? ` · ${jour(c.updated_at)}` : ""}
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      {j && (
                        <button type="button" onClick={() => ouvrir(j)} className="rounded-full border border-border px-3 py-1 text-[12.5px] font-semibold text-avisdoc-ink hover:border-avisdoc-ink">
                          Modifier
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Journees({ journees, ouvrir }: { journees: JourneeDepistage[]; ouvrir: (j: JourneeDepistage) => void }) {
  const { index } = useExpertises();
  const corrections = useCorrections();
  const corrigees = useMemo(() => new Set(corrections.map((c) => c.journee_cle)), [corrections]);
  const [recherche, setRecherche] = useState("");
  const [sansAvis, setSansAvis] = useState(false);
  const [tous, setTous] = useState(false);
  const auj = aujourdhuiISO();
  const liste = useMemo(() => {
    const q = sansAccents(recherche.trim());
    return journees
      .filter((j) => j.date && j.date < auj)
      .filter((j) => !q || sansAccents(`${j.client} ${j.lieu} ${j.date} ${j.requerant} ${j.requis}`).includes(q))
      .filter((j) => !sansAvis || !(index.get(cleJournee(j))?.length ?? 0))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [journees, recherche, sansAvis, index, auj]);
  const visibles = tous ? liste : liste.slice(0, 30);
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <SectionLabel>Journées passées · {liste.length}</SectionLabel>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
            <input type="checkbox" checked={sansAvis} onChange={(e) => setSansAvis(e.target.checked)} /> Sans expertise
          </label>
          <span className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Client, lieu, date, requérant…"
              className="rounded-full border border-border bg-card py-1.5 pl-8 pr-3 text-[13px] text-avisdoc-ink"
            />
          </span>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-[13px]">
          <thead>
            <tr className="text-[11.5px] text-muted-foreground">
              <th className="px-5 py-2.5 font-semibold">Journée</th>
              <th className="px-3 py-2.5 font-semibold">Requérants (expertises)</th>
              <th className="px-3 py-2.5 font-semibold">Experts (expertises)</th>
              <th className="px-3 py-2.5 text-right font-semibold">Expertises</th>
              <th className="px-5 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {visibles.map((j) => {
              const cle = cleJournee(j);
              const avis = index.get(cle) ?? [];
              const req = [...new Set(avis.map((e) => e.requerant.trim()).filter(Boolean))];
              const exp = [...new Map(avis.filter((e) => e.requis.trim()).map((e) => [cleP(e.requis), e.requis.trim()])).values()];
              return (
                <tr key={`${cle}#${j.id}`} className="border-t border-border align-top">
                  <td className="px-5 py-2.5">
                    <div className="font-semibold text-avisdoc-ink">
                      {j.client || "(sans client)"}
                      {corrigees.has(cle) && <span className="ml-2 rounded-full bg-avisdoc-teal/15 px-2 py-0.5 text-[11px] font-semibold text-avisdoc-teal">corrigée</span>}
                      {j.historique && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">historique</span>}
                    </div>
                    <div className="text-[11.5px] text-muted-foreground">
                      {jour(j.date)} · {j.lieu}
                    </div>
                  </td>
                  <td className="max-w-[260px] px-3 py-2.5 text-[12.5px]">{req.length ? req.map((r) => <div key={r} className="truncate"><NomPro nom={r} /></div>) : <span className="text-muted-foreground">—</span>}</td>
                  <td className="max-w-[220px] px-3 py-2.5 text-[12.5px]">{exp.length ? exp.map((r) => <div key={r} className="truncate"><NomPro nom={r} /></div>) : <span className="text-muted-foreground">—</span>}</td>
                  <td className={cn("px-3 py-2.5 text-right", avis.length ? "text-avisdoc-ink" : "font-semibold text-amber-700")}>{avis.length}</td>
                  <td className="px-5 py-2.5 text-right">
                    <button type="button" onClick={() => ouvrir(j)} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-[12.5px] font-semibold text-avisdoc-ink hover:border-avisdoc-ink">
                      <Wand2 className="size-3.5" /> Corriger
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {liste.length > visibles.length && (
          <div className="border-t border-border px-5 py-2.5">
            <button type="button" onClick={() => setTous(true)} className="text-[12.5px] font-semibold text-avisdoc-ink hover:underline">
              Voir les {liste.length} journées
            </button>
          </div>
        )}
      </div>
    </Card>
  );
}
