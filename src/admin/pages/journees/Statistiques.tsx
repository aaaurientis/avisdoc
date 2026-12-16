// Statistiques › Vue globale — en trois parties, sous les mêmes filtres (période, client, requis) :
// 1. Journées : combien et quand, confirmation des journées à venir, avancement des contrats ;
// 2. Expertises : l'essentiel des avis (détail sur la page Expertises) ;
// 3. Journées et expertises : avis rendus en journée, journées sans avis, consultation en / hors journée.

import { useEffect, useMemo, useState } from "react";
import { Card, SectionLabel } from "../../components/ui";
import { useExpertisesStats, useJournees, useRegles } from "../../data/journeesStore";
import { cleJournee, issueDe, MASQUE, MOTIF_MASQUE, resultatsVisibles, type Expertise } from "../../lib/expertises";
import { avecPatients, nombrePatients } from "../../lib/patients";
import { BoutonRapport, ouvrirCompteRendu, ouvrirRapport } from "./ExpertisesJournee";
import { journeeDesAvis, LIBELLES_PERSONNE, personnes, type TypePersonne } from "../../lib/comptesRendus";
import { comptesRequerants } from "../../data/comptesRequerants";
import type { CompteRequerant } from "../../lib/patients";
import { PartieExpertises, PartieLien, Titre } from "./VueGlobaleParties";
import {
  aujourdhuiISO,
  compterPar,
  contrats,
  dansLaPlage,
  estPassee,
  plageDe,
  nbJournees,
  parMois,
  preparation,
  type ChoixPeriode,
  type JourneeDepistage,
  type Plage,
} from "../../lib/journees";
import { cn } from "@/lib/utils";
import { requisMasque } from "../../lib/masquage";
import { AxeMois, CadreJournees, Choix, capitale, jour, nombre, pct, selectCls } from "./commun";
import NomPro, { nomPro } from "../../components/NomPro";

const PERIODES: { cle: ChoixPeriode; label: string }[] = [
  { cle: "avenir", label: "À venir" },
  { cle: "30j", label: "30 jours" },
  { cle: "90j", label: "90 jours" },
  { cle: "12m", label: "12 mois" },
  { cle: "annee", label: "Cette année" },
  { cle: "anneePrecedente", label: "Année dernière" },
  { cle: "tout", label: "Tout" },
  { cle: "dates", label: "Dates…" },
];

const SANS_BORNE: Plage = { debut: null, fin: null };

type Axe = "requis" | "requerant" | "lieu" | "client" | "typologie";
const AXES: { cle: Axe; label: string }[] = [
  { cle: "typologie", label: "Typologie" },
  { cle: "requis", label: "Requis" },
  { cle: "requerant", label: "Requérant" },
  { cle: "lieu", label: "Lieu" },
  { cle: "client", label: "Client" },
];

const mois = (cle: string) => capitale(new Date(`${cle}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "short", year: "2-digit" }));

export default function Statistiques() {
  return (
    <CadreJournees titre="Vue globale">
      <Contenu />
    </CadreJournees>
  );
}

function Contenu() {
  const { extraction } = useJournees();
  // Période : un raccourci, ou deux dates (« Dates… »). Elle s'applique aux trois parties et au rapport.
  const [choix, setChoix] = useState<ChoixPeriode>("tout");
  const [dates, setDates] = useState<Plage>(SANS_BORNE);
  const plage = useMemo(() => plageDe(choix, dates), [choix, dates]);
  const [client, setClient] = useState("");
  const [requis, setRequis] = useState("");
  const [axe, setAxe] = useState<Axe>("requis");

  const toutes = useMemo(() => extraction?.journees ?? [], [extraction]);
  const clients = useMemo(() => compterPar(toutes, (j) => j.client).map((c) => c.cle), [toutes]);
  // Requis masqués (Admin › Réglages › Statistiques) : absents des listes.
  const lesRequis = useMemo(() => compterPar(toutes, (j) => j.requis).map((c) => c.cle).filter((r) => !requisMasque(r)), [toutes]);
  const journees = useMemo(
    () => dansLaPlage(toutes, plage, (j) => j.date).filter((j) => (!client || j.client === client) && (!requis || j.requis === requis)),
    [toutes, plage, client, requis],
  );
  const auj = aujourdhuiISO();
  const passees = journees.filter((j) => estPassee(j, auj));
  const aVenir = journees.filter((j) => !estPassee(j, auj));
  const prochaine = [...aVenir].sort((a, b) => a.date.localeCompare(b.date))[0];

  return (
    <>
      {/* Un seul rang de filtres, au-dessus de tout ce qu'ils pilotent. */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {PERIODES.map((p) => (
          <button
            key={p.cle}
            type="button"
            onClick={() => setChoix(p.cle)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors",
              choix === p.cle ? "border-avisdoc-ink bg-avisdoc-ink text-white" : "border-border bg-card text-muted-foreground hover:text-avisdoc-ink",
            )}
          >
            {p.label}
          </button>
        ))}
        <Choix valeur={client} changer={setClient} options={clients} tous="Tous les clients" />
        <Choix valeur={requis} changer={setRequis} options={lesRequis} tous="Tous les requis" noms />
      </div>
      {choix === "dates" && (
        <div className="-mt-2 mb-5 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          <label className="inline-flex items-center gap-2">
            Du
            <input type="date" value={dates.debut ?? ""} onChange={(e) => setDates((d) => ({ ...d, debut: e.target.value || null }))} className="rounded-full border border-border bg-card px-3 py-1.5 text-avisdoc-ink" />
          </label>
          <label className="inline-flex items-center gap-2">
            au
            <input type="date" value={dates.fin ?? ""} onChange={(e) => setDates((d) => ({ ...d, fin: e.target.value || null }))} className="rounded-full border border-border bg-card px-3 py-1.5 text-avisdoc-ink" />
          </label>
          <span>Les bornes sont incluses ; le rapport d'un contrat porte sur ces dates.</span>
        </div>
      )}
      {choix !== "dates" && (plage.debut || plage.fin) && (
        <p className="-mt-2 mb-5 text-[12.5px] text-muted-foreground">
          Période : {plage.debut ? `du ${jour(plage.debut)}` : "depuis le début"}
          {plage.fin ? ` au ${jour(plage.fin)}` : choix === "avenir" ? "" : " à aujourd'hui (et journées à venir)"} · le rapport d'un contrat porte sur cette période.
        </p>
      )}

      <Titre numero="01" titre="Journées" />
      <div className="hub-kpi-grid mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Journées" valeur={nombre(nbJournees(journees))} pied={`sur ${nombre(nbJournees(toutes))} dans l'extraction${journees.length > nbJournees(journees) ? ` · ${journees.length - nbJournees(journees)} jour(s) regroupé(s)` : ""}`} />
        <Kpi label="Passées" valeur={nombre(nbJournees(passees))} pied={journees.length ? `${pct(nbJournees(passees), nbJournees(journees))} % des journées` : "—"} />
        <Kpi label="À venir" valeur={nombre(nbJournees(aVenir))} pied={prochaine ? `prochaine : ${jour(prochaine.date, { day: "numeric", month: "short" })}` : "aucune"} />
        <Kpi
          label="Clients"
          valeur={nombre(new Set(journees.map((j) => j.client)).size)}
          pied={`${nombre(new Set(journees.map((j) => j.requis).filter(Boolean)).size)} requis mobilisés`}
        />
      </div>

      {journees.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">Aucune journée pour ces filtres.</Card>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_380px]">
            <Card className="p-[22px]">
              <h2 className="font-display text-lg font-semibold text-avisdoc-ink">Journées par mois</h2>
              <p className="mb-4 text-[12.5px] text-muted-foreground">Selon la date de la journée.</p>
              <BarresMois journees={journees} />
            </Card>
            <Card className="p-[22px]">
              <h2 className="font-display text-lg font-semibold text-avisdoc-ink">Confirmation des journées à venir</h2>
              <PreparationCarte journees={aVenir} />
            </Card>
          </div>

          <Card className="mb-6 overflow-hidden">
            <div className="border-b border-border px-5 py-3.5">
              <SectionLabel>Avancement des contrats</SectionLabel>
            </div>
            <Contrats journees={journees} plage={plage} />
          </Card>
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
            <Card className="p-[22px]">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="font-display text-lg font-semibold text-avisdoc-ink">Répartition</h2>
                <select value={axe} onChange={(e) => setAxe(e.target.value as Axe)} className={selectCls} aria-label="Répartir par">
                  {AXES.map((a) => (
                    <option key={a.cle} value={a.cle}>
                      Par {a.label.toLowerCase()}
                    </option>
                  ))}
                </select>
              </div>
              <Repartition journees={journees} axe={axe} />
            </Card>
          </div>
        </>
      )}

      {/* « À venir » ne concerne que les journées : les avis sont pris sur toute l'extraction. */}
      <PartieExpertises plage={choix === "avenir" ? SANS_BORNE : plage} client={client} requis={requis} journees={journees} />
      <PartieLien plage={choix === "avenir" ? SANS_BORNE : plage} client={client} requis={requis} journees={journees} />
      <ComptesRendus plage={choix === "avenir" ? SANS_BORNE : plage} client={client} />
    </>
  );
}

function Kpi({ label, valeur, pied }: { label: string; valeur: string; pied: string }) {
  return (
    <Card className="p-5">
      <SectionLabel>{label}</SectionLabel>
      <div className="mt-2 font-display text-[30px] font-bold text-avisdoc-ink">{valeur}</div>
      <div className="mt-1 truncate text-[12.5px] text-muted-foreground">{pied}</div>
    </Card>
  );
}

/** Une barre par mois, sans trou. Survol : le mois et son nombre de journées. */
function BarresMois({ journees }: { journees: JourneeDepistage[] }) {
  const [survol, setSurvol] = useState<number | null>(null);
  const serie = useMemo(() => parMois(journees), [journees]);
  const max = Math.max(1, ...serie.map((m) => m.nombre));
  const actif = survol !== null ? serie[survol] : null;
  return (
    <div>
      <div className="relative">
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-border" />
        <span className="pointer-events-none absolute -top-2.5 right-0 bg-card pl-1.5 text-[11px] text-muted-foreground">{nombre(max)}</span>
        <div className="flex h-44 items-end gap-[2px] border-b border-border" onMouseLeave={() => setSurvol(null)}>
          {serie.map((m, i) => (
            <div key={m.cle} className="flex h-full min-w-0 flex-1 items-end" onMouseEnter={() => setSurvol(i)} aria-label={`${mois(m.cle)} : ${m.nombre} journées`}>
              <div
                className={cn("mx-auto w-full max-w-[56px] rounded-t-[4px] bg-avisdoc-teal transition-opacity", survol !== null && survol !== i && "opacity-40")}
                style={{ height: m.nombre ? `${(m.nombre / max) * 100}%` : "2px" }}
              />
            </div>
          ))}
        </div>
      </div>
      <AxeMois etiquettes={serie.map((m) => mois(m.cle))} actif={survol} />
      <div className="mt-3 min-h-[20px] text-[12.5px] text-muted-foreground">
        {actif ? (
          <>
            <span className="font-semibold text-avisdoc-ink">{mois(actif.cle)}</span> · {nombre(actif.nombre)} journée{actif.nombre > 1 ? "s" : ""}
          </>
        ) : (
          "Survolez une barre pour le détail."
        )}
      </div>
    </div>
  );
}

function PreparationCarte({ journees }: { journees: JourneeDepistage[] }) {
  const { reglesDe } = useRegles();
  const p = preparation(journees, reglesDe);
  if (!p.total) return <p className="mt-3 text-sm text-muted-foreground">Aucune journée à venir sur ces filtres.</p>;
  // Chaque critère est compté sur les seules journées dont la typologie l'exige.
  const lignes = [
    { label: "Journées confirmées", n: p.confirmees, sur: p.total },
    ...p.criteres.map((c) => ({ label: c.label, n: c.acquises, sur: c.exigees })),
  ];
  return (
    <div className="mt-1">
      <p className="mb-4 text-[12.5px] text-muted-foreground">
        {nombre(p.total)} journée{p.total > 1 ? "s" : ""} à venir. Ce qui est exigé dépend de la typologie du client (Admin › Typologies clients).
      </p>
      <div className="flex flex-col gap-3.5">
        {lignes.map((l) => (
          <div key={l.label}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="font-semibold text-avisdoc-ink">{l.label}</span>
              <span className="shrink-0 text-muted-foreground">
                {l.n} / {l.sur}
              </span>
            </div>
            <div className="h-2 rounded-full bg-muted">
              <div className="h-2 rounded-full bg-avisdoc-teal" style={{ width: `${pct(l.n, l.sur)}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Contrats({ journees, plage }: { journees: JourneeDepistage[]; plage: Plage }) {
  const [vue, setVue] = useState<"contrat" | "client">("contrat");
  const parContrat = useMemo(() => contrats(journees), [journees]);
  const { typologieDe, rapprochementDe } = useRegles();
  const { index, statut, expertises } = useExpertisesStats();
  const nouveau = useMemo(() => avecPatients(expertises), [expertises]);
  /**
   * Patients nécessitant un suivi : avis qui conseillent une consultation ou une exérèse, sur les avis
   * dont la recommandation est renseignée. Masqué sur 20 dossiers ou moins (règle de l'AIPD).
   */
  const suivi = (liste: Expertise[]) => {
    const uniques = [...new Map(liste.map((e) => [e.id, e])).values()];
    let n = 0;
    let renseignes = 0;
    for (const e of uniques) {
      const i = issueDe(e);
      if (!i) continue;
      renseignes++;
      if (i !== "non-indispensable") n++;
    }
    return resultatsVisibles(uniques.length) && renseignes ? `${nombre(n)} · ${pct(n, renseignes)} %` : MASQUE;
  };
  const avisListe = (client: string | null, devis: string | null) =>
    journees.filter((j) => (client === null || j.client === client) && (devis === null || j.devis === devis)).flatMap((j) => index.get(cleJournee(j)) ?? []);
  /** Avis rendus : la somme des avis des journées (d'un contrat, ou de tous les contrats du client). */
  const avisDe = (client: string, devis: string | null) =>
    journees.filter((j) => j.client === client && (devis === null || j.devis === devis)).reduce((s, j) => s + (index.get(cleJournee(j))?.length ?? 0), 0);

  // Par client : les contrats du client cumulés (commandées seulement si tous les devis les donnent).
  const lignes = useMemo(() => {
    if (vue === "contrat") return parContrat.map((c) => ({ ...c, devis: c.devis as string | null, nbDevis: 1 }));
    const m = new Map<string, { client: string; devis: string | null; nbDevis: number; commandees: number | null; planifiees: number; passees: number; prochaine: string | null }>();
    for (const c of parContrat) {
      const x = m.get(c.client) ?? { client: c.client, devis: null, nbDevis: 0, commandees: 0, planifiees: 0, passees: 0, prochaine: null };
      x.nbDevis++;
      x.commandees = x.commandees === null || c.commandees === null ? null : x.commandees + c.commandees;
      x.planifiees += c.planifiees;
      x.passees += c.passees;
      if (c.prochaine && (!x.prochaine || c.prochaine < x.prochaine)) x.prochaine = c.prochaine;
      m.set(c.client, x);
    }
    return [...m.values()].sort((a, b) => b.planifiees - a.planifiees || a.client.localeCompare(b.client));
  }, [vue, parContrat]);

  const total = lignes.reduce((t, c) => ({
    commandees: t.commandees === null || c.commandees === null ? null : t.commandees + c.commandees,
    planifiees: t.planifiees + c.planifiees, passees: t.passees + c.passees,
    prochaine: c.prochaine && (!t.prochaine || c.prochaine < t.prochaine) ? c.prochaine : t.prochaine,
  }), { commandees: 0 as number | null, planifiees: 0, passees: 0, prochaine: null as string | null });
  const avisTotal = journees.reduce((s, j) => s + (index.get(cleJournee(j))?.length ?? 0), 0);
  /** Patients : dédupliqués sur chaque journée (patient_id), additionnés d'une journée à l'autre. */
  const patientsDe = (client: string | null, devis: string | null) =>
    journees
      .filter((j) => (client === null || j.client === client) && (devis === null || j.devis === devis))
      .reduce((s, j) => s + nombrePatients(index.get(cleJournee(j)) ?? []), 0);

  return (
    <div className="overflow-x-auto">
      <div className="flex justify-end px-5 pt-3">
        <div className="flex gap-0.5 rounded-full border border-border bg-card p-0.5 text-[12px] font-semibold">
          {(["contrat", "client"] as const).map((v) => (
            <button key={v} type="button" onClick={() => setVue(v)}
              className={cn("rounded-full px-3 py-1 transition-colors", vue === v ? "bg-avisdoc-ink text-white" : "text-muted-foreground hover:text-avisdoc-ink")}>
              {v === "contrat" ? "Par contrat" : "Par client"}
            </button>
          ))}
        </div>
      </div>
      <table className="w-full min-w-[1000px] text-left text-[13px]">
        <thead>
          <tr className="text-[11.5px] text-muted-foreground">
            <th className="min-w-[200px] px-5 py-2.5 font-semibold">{vue === "contrat" ? "Client · devis" : "Client"}</th>
            <th className="px-3 py-2.5 text-right font-semibold">Commandées</th>
            <th className="px-3 py-2.5 text-right font-semibold">Planifiées</th>
            <th className="px-3 py-2.5 text-right font-semibold">Passées</th>
            <th className="w-32 px-3 py-2.5 font-semibold">Avancement</th>
            <th className="px-3 py-2.5 font-semibold">Prochaine</th>
            <th className="px-3 py-2.5 text-right font-semibold">Avis</th>
            {nouveau && <th className="px-3 py-2.5 text-right font-semibold" title="Patients distincts de chaque journée (un patient vu deux fois le même jour compte une fois), additionnés">Patients</th>}
            <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold" title="Avis rendus ÷ journées passées">Avis / journée</th>
            <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold" title="Patients nécessitant un suivi : consultation conseillée ou exérèse (masqué sur 20 dossiers ou moins)">Suivi nécessaire</th>
            <th className="px-5 py-2.5 font-semibold">Rapport</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((c) => {
            const base = c.commandees ?? c.planifiees;
            const avis = avisDe(c.client, c.devis);
            return (
              <tr key={`${c.client}|${c.devis ?? "*"}`} className="border-t border-border">
                <td className="px-5 py-2.5">
                  <div className="font-semibold text-avisdoc-ink">{c.client || "(sans client)"}</div>
                  <div className="text-[11.5px] text-muted-foreground">
                    {vue === "contrat" ? (c.devis || "sans n° de devis") : `${c.nbDevis} contrat${c.nbDevis > 1 ? "s" : ""}`} ·{" "}
                    {rapprochementDe(c.client) ? (
                      <span title={`Client Qonto : ${rapprochementDe(c.client)!.affectation.nom_qonto}`}>
                        {typologieDe(c.client)?.nom ?? "règle par défaut"}
                        {rapprochementDe(c.client)!.par === "approche" && ` (nom proche : ${rapprochementDe(c.client)!.affectation.nom_qonto})`}
                      </span>
                    ) : (
                      <span className="font-semibold text-amber-700" title="Aucun client Qonto rapproché : la typologie par défaut s'applique. À rattacher dans Admin › Typologies de clients.">
                        non rapproché de Qonto · {typologieDe(c.client)?.nom ?? "règle par défaut"} par défaut
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right text-avisdoc-ink">{c.commandees ?? "—"}</td>
                <td className="px-3 py-2.5 text-right text-avisdoc-ink">{c.planifiees}</td>
                <td className="px-3 py-2.5 text-right text-avisdoc-ink">{c.passees}</td>
                <td className="px-3 py-2.5" title={`${c.passees} passées sur ${base}`}>
                  <div className="h-2 rounded-full bg-muted">
                    <div className="h-2 rounded-full bg-avisdoc-teal" style={{ width: `${Math.min(100, pct(c.passees, base))}%` }} />
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{c.prochaine ? jour(c.prochaine, { day: "numeric", month: "short" }) : "—"}</td>
                <td className="px-3 py-2.5 text-right text-avisdoc-ink">{statut === "pret" ? nombre(avis) : "…"}</td>
                {nouveau && <td className="px-3 py-2.5 text-right text-avisdoc-ink">{nombre(patientsDe(c.client, c.devis))}</td>}
                <td className="px-3 py-2.5 text-right text-avisdoc-ink">{statut !== "pret" ? "…" : c.passees ? nombre(Math.round(avis / c.passees)) : "—"}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right text-avisdoc-ink" title={avis > 20 ? undefined : MOTIF_MASQUE}>
                  {statut !== "pret" ? "…" : suivi(avisListe(c.client, c.devis))}
                </td>
                <td className="px-5 py-2.5">
                  <BoutonRapport nbAvis={avis} onClick={() => ouvrirRapport({ client: c.client, devis: c.devis, plage })} libelle="Rapport" />
                </td>
              </tr>
            );
          })}
          {lignes.length > 1 && (
            <tr className="border-t-2 border-border bg-muted/40 font-semibold">
              <td className="px-5 py-2.5 text-avisdoc-ink">Total · {lignes.length} {vue === "contrat" ? "contrats" : "clients"}</td>
              <td className="px-3 py-2.5 text-right text-avisdoc-ink">{total.commandees ?? "—"}</td>
              <td className="px-3 py-2.5 text-right text-avisdoc-ink">{total.planifiees}</td>
              <td className="px-3 py-2.5 text-right text-avisdoc-ink">{total.passees}</td>
              <td className="px-3 py-2.5">
                <div className="h-2 rounded-full bg-muted">
                  <div className="h-2 rounded-full bg-avisdoc-ink/70" style={{ width: `${Math.min(100, pct(total.passees, total.commandees ?? total.planifiees))}%` }} />
                </div>
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{total.prochaine ? jour(total.prochaine, { day: "numeric", month: "short" }) : "—"}</td>
              <td className="px-3 py-2.5 text-right text-avisdoc-ink">{statut === "pret" ? nombre(avisTotal) : "…"}</td>
              {nouveau && <td className="px-3 py-2.5 text-right text-avisdoc-ink">{nombre(patientsDe(null, null))}</td>}
              <td className="px-3 py-2.5 text-right text-avisdoc-ink">{statut !== "pret" ? "…" : total.passees ? nombre(Math.round(avisTotal / total.passees)) : "—"}</td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right text-avisdoc-ink">{statut !== "pret" ? "…" : suivi(avisListe(null, null))}</td>
              <td />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Repartition({ journees, axe }: { journees: JourneeDepistage[]; axe: Axe }) {
  const estNom = axe === "requis" || axe === "requerant";
  const { typologieDe } = useRegles();
  const parts = useMemo(() => {
    const toutes = compterPar(journees, (j) => (axe === "typologie" ? typologieDe(j.client)?.nom ?? "Règle par défaut" : j[axe]))
      .filter((c) => !(axe === "requis" && requisMasque(c.cle)));
    if (toutes.length <= 10) return toutes;
    return [...toutes.slice(0, 10), { cle: "Autres", nombre: toutes.slice(10).reduce((s, p) => s + p.nombre, 0) }];
  }, [journees, axe, typologieDe]);
  const total = parts.reduce((s, p) => s + p.nombre, 0);
  const max = Math.max(1, ...parts.map((p) => p.nombre));
  return (
    <div className="flex flex-col gap-3">
      {parts.map((p) => (
        <div key={p.cle} title={`${estNom ? nomPro(p.cle) : p.cle} : ${p.nombre} journées (${pct(p.nombre, total)} %)`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate font-semibold text-avisdoc-ink">{estNom ? <NomPro nom={p.cle} /> : p.cle}</span>
            <span className="shrink-0 text-muted-foreground">
              {nombre(p.nombre)} · {pct(p.nombre, total)} %
            </span>
          </div>
          <div className="h-2 rounded-full bg-muted">
            <div className="h-2 rounded-full bg-avisdoc-teal" style={{ width: `${(p.nombre / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Comptes rendus individuels : un requérant ou un expert, sur la période (et le client) choisis en
 * haut de page — comme le rapport d'un contrat. Le compte rendu s'ouvre dans un nouvel onglet, où la
 * période se règle encore.
 */
function ComptesRendus({ plage, client }: { plage: Plage; client: string }) {
  const { extraction } = useJournees();
  const { expertises, index, statut } = useExpertisesStats();
  const [type, setType] = useState<TypePersonne>("requerant");
  const [recherche, setRecherche] = useState("");
  const [tous, setTous] = useState(false);
  const [comptes, setComptes] = useState<Map<string, CompteRequerant> | null>(null);
  useEffect(() => {
    void comptesRequerants().then(setComptes);
  }, []);
  const journeeDe = useMemo(() => journeeDesAvis(extraction?.journees ?? [], index), [extraction, index]);
  const lignes = useMemo(
    () => (statut === "pret" ? personnes(expertises, type, plage, journeeDe, client || null) : []),
    [statut, expertises, type, plage, journeeDe, client],
  );
  const nomDe = (cle: string, nom: string) => (type === "requerant" ? comptes?.get(cle)?.nom || nom : nom);
  const filtrees = lignes.filter((l) => !recherche || `${nomDe(l.cle, l.nom)} ${l.nom}`.toLowerCase().includes(recherche.toLowerCase()));
  const visibles = tous ? filtrees : filtrees.slice(0, 15);
  const l = LIBELLES_PERSONNE[type];

  return (
    <>
      <Titre numero="04" titre="Comptes rendus individuels" />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div>
            <SectionLabel>Par {l.un}</SectionLabel>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              Activité de chaque {l.un} sur la période choisie en haut de page{client ? `, pour ${client}` : ""} ; le compte rendu se règle encore à l'ouverture.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder={`Chercher un ${l.un}`}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-[13px] text-avisdoc-ink"
            />
            <div className="flex gap-0.5 rounded-full border border-border bg-card p-0.5 text-[12px] font-semibold">
              {(["requerant", "requis"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setType(v)}
                  className={cn("rounded-full px-3 py-1 transition-colors", type === v ? "bg-avisdoc-ink text-white" : "text-muted-foreground hover:text-avisdoc-ink")}
                >
                  {capitale(LIBELLES_PERSONNE[v].des)}
                </button>
              ))}
            </div>
          </div>
        </div>
        {statut !== "pret" ? (
          <p className="px-5 py-4 text-[13px] text-muted-foreground">Lecture des expertises…</p>
        ) : !filtrees.length ? (
          <p className="px-5 py-4 text-[13px] text-muted-foreground">Aucun {l.un} avec des avis sur ces filtres.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[13px]">
              <thead>
                <tr className="text-[11.5px] text-muted-foreground">
                  <th className="min-w-[220px] px-5 py-2.5 font-semibold">{capitale(l.un)}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Avis</th>
                  <th className="px-3 py-2.5 text-right font-semibold" title="Patients distincts de chaque journée (hors journée : de chaque mois), additionnés">Patients</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Journées</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Hors journée</th>
                  <th className="px-3 py-2.5 font-semibold">Dernier avis</th>
                  <th className="px-5 py-2.5 font-semibold">Compte rendu</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((p) => (
                  <tr key={p.cle} className="border-t border-border">
                    <td className="px-5 py-2.5">
                      <div className="font-semibold text-avisdoc-ink">
                        <NomPro nom={nomDe(p.cle, p.nom)} />
                      </div>
                      {type === "requerant" && nomDe(p.cle, p.nom) !== p.nom && <div className="text-[11.5px] text-muted-foreground">{nomPro(p.nom)}</div>}
                    </td>
                    <td className="px-3 py-2.5 text-right text-avisdoc-ink">{nombre(p.avis)}</td>
                    <td className="px-3 py-2.5 text-right text-avisdoc-ink">{nombre(p.patients)}</td>
                    <td className="px-3 py-2.5 text-right text-avisdoc-ink">{nombre(p.journees)}</td>
                    <td className="px-3 py-2.5 text-right text-avisdoc-ink">{nombre(p.horsJournee)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{jour(p.dernier, { day: "numeric", month: "short", year: "numeric" })}</td>
                    <td className="px-5 py-2.5">
                      <BoutonRapport nbAvis={p.avis} onClick={() => ouvrirCompteRendu(type, p.cle, plage, client || undefined)} libelle="Compte rendu" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtrees.length > visibles.length && (
              <div className="border-t border-border px-5 py-2.5">
                <button type="button" onClick={() => setTous(true)} className="text-[12.5px] font-semibold text-avisdoc-ink hover:underline">
                  Voir les {filtrees.length} {l.des}
                </button>
              </div>
            )}
          </div>
        )}
      </Card>
    </>
  );
}
