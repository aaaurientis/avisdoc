// Statistiques › Comptes rendus — tous les rapports aux couleurs AvisDoc au même endroit, sous une
// même période (et un même client) : par contrat, par client, par requérant, par expert.
// Chaque rapport s'ouvre dans un nouvel onglet, où sa période se règle encore (du / au).

import { useEffect, useMemo, useState } from "react";
import { Card, SectionLabel } from "../../components/ui";
import { useExpertisesStats, useJournees } from "../../data/journeesStore";
import { comptesRequerants } from "../../data/comptesRequerants";
import { journeeDesAvis, LIBELLES_PERSONNE, personnes, type TypePersonne } from "../../lib/comptesRendus";
import { compterPar, dansLaPlage, plageDe, type ChoixPeriode, type Plage } from "../../lib/journees";
import type { CompteRequerant } from "../../lib/patients";
import { cn } from "@/lib/utils";
import NomPro, { nomPro } from "../../components/NomPro";
import { BoutonRapport, ouvrirCompteRendu } from "./ExpertisesJournee";
import { CadreJournees, Choix, capitale, jour, nombre } from "./commun";
import { Contrats, PERIODES } from "./Statistiques";

type Vue = "contrat" | "client" | TypePersonne;
const VUES: { cle: Vue; label: string }[] = [
  { cle: "contrat", label: "Par contrat" },
  { cle: "client", label: "Par client" },
  { cle: "requerant", label: "Par requérant" },
  { cle: "requis", label: "Par expert" },
];
// « À venir » n'a pas de sens pour un compte rendu : on part des 12 derniers mois.
const CHOIX = PERIODES.filter((p) => p.cle !== "avenir");

export default function ComptesRendus() {
  return (
    <CadreJournees titre="Comptes rendus">
      <Contenu />
    </CadreJournees>
  );
}

function Contenu() {
  const { extraction } = useJournees();
  const [vue, setVue] = useState<Vue>("contrat");
  const [choix, setChoix] = useState<ChoixPeriode>("12m");
  const [dates, setDates] = useState<Plage>({ debut: null, fin: null });
  const plage = useMemo(() => plageDe(choix, dates), [choix, dates]);
  const [client, setClient] = useState("");
  const toutes = useMemo(() => extraction?.journees ?? [], [extraction]);
  const clients = useMemo(() => compterPar(toutes, (j) => j.client).map((c) => c.cle), [toutes]);
  const journees = useMemo(() => dansLaPlage(toutes, plage, (j) => j.date).filter((j) => !client || j.client === client), [toutes, plage, client]);

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="mr-2 flex gap-0.5 rounded-full border border-border bg-card p-0.5 text-[13px] font-semibold">
          {VUES.map((v) => (
            <button
              key={v.cle}
              type="button"
              onClick={() => setVue(v.cle)}
              className={cn("rounded-full px-3.5 py-1.5 transition-colors", vue === v.cle ? "bg-avisdoc-ink text-white" : "text-muted-foreground hover:text-avisdoc-ink")}
            >
              {v.label}
            </button>
          ))}
        </div>
        {CHOIX.map((p) => (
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
      </div>
      {choix === "dates" ? (
        <div className="-mt-2 mb-5 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          <label className="inline-flex items-center gap-2">
            Du
            <input type="date" value={dates.debut ?? ""} onChange={(e) => setDates((d) => ({ ...d, debut: e.target.value || null }))} className="rounded-full border border-border bg-card px-3 py-1.5 text-avisdoc-ink" />
          </label>
          <label className="inline-flex items-center gap-2">
            au
            <input type="date" value={dates.fin ?? ""} onChange={(e) => setDates((d) => ({ ...d, fin: e.target.value || null }))} className="rounded-full border border-border bg-card px-3 py-1.5 text-avisdoc-ink" />
          </label>
          <span>Les bornes sont incluses.</span>
        </div>
      ) : (
        <p className="-mt-2 mb-5 text-[12.5px] text-muted-foreground">
          Période : {plage.debut ? `du ${jour(plage.debut)}` : "depuis le début"}
          {plage.fin ? ` au ${jour(plage.fin)}` : " à aujourd'hui"} · chaque rapport porte sur cette période.
        </p>
      )}

      {vue === "contrat" || vue === "client" ? (
        <Card className="overflow-hidden">
          <div className="border-b border-border px-5 py-3.5">
            <SectionLabel>{vue === "contrat" ? "Par contrat" : "Par client"}</SectionLabel>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              {vue === "contrat" ? "Bilan des journées de dépistage de chaque contrat (devis)." : "Bilan des journées de dépistage de tous les contrats de chaque client."}
            </p>
          </div>
          {journees.length ? <Contrats journees={journees} plage={plage} vue={vue} /> : <p className="px-5 py-4 text-[13px] text-muted-foreground">Aucune journée sur ces filtres.</p>}
        </Card>
      ) : (
        <ListePersonnes key={vue} type={vue} plage={plage} client={client} />
      )}
    </>
  );
}

/** Les requérants ou les experts actifs sur la période, chacun avec son bouton « Compte rendu ». */
function ListePersonnes({ type, plage, client }: { type: TypePersonne; plage: Plage; client: string }) {
  const { extraction } = useJournees();
  const { expertises, index, statut } = useExpertisesStats();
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
    <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div>
            <SectionLabel>Par {l.un}</SectionLabel>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              Activité de chaque {l.un} sur la période choisie{client ? `, pour ${client}` : ""} ; la période se règle encore dans le compte rendu ouvert.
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
  );
}
