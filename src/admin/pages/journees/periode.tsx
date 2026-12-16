// Sélection de la période, la même sur toutes les pages Statistiques (Vue globale, Carte, Expertises,
// Zones à risque, Tableau croisé, Comptes rendus) : des raccourcis, ou deux dates (« Dates… »).
import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { plageDe, type ChoixPeriode, type Plage } from "../../lib/journees";
import { jour } from "./commun";

export const PERIODES: { cle: ChoixPeriode; label: string }[] = [
  { cle: "avenir", label: "À venir" },
  { cle: "30j", label: "30 jours" },
  { cle: "90j", label: "90 jours" },
  { cle: "12m", label: "12 mois" },
  { cle: "annee", label: "Cette année" },
  { cle: "anneePrecedente", label: "Année dernière" },
  { cle: "tout", label: "Tout" },
  { cle: "dates", label: "Dates…" },
];

export const SANS_BORNE: Plage = { debut: null, fin: null };

/** Le choix de période d'une page et sa plage (bornes AAAA-MM-JJ incluses). */
export function usePeriode(initial: ChoixPeriode = "tout", datesInitiales: Plage = SANS_BORNE) {
  const [choix, setChoix] = useState<ChoixPeriode>(initial);
  const [dates, setDates] = useState<Plage>(datesInitiales);
  const plage = useMemo(() => plageDe(choix, dates), [choix, dates]);
  return { choix, setChoix, dates, setDates, plage };
}

/**
 * Les pastilles de période, à placer dans la rangée de filtres de la page. `sansAvenir` : pour les
 * pages sur les avis rendus, où « À venir » n'a pas de sens.
 */
export function PastillesPeriode({ choix, changer, sansAvenir = false }: { choix: ChoixPeriode; changer: (c: ChoixPeriode) => void; sansAvenir?: boolean }) {
  return (
    <>
      {PERIODES.filter((p) => !sansAvenir || p.cle !== "avenir").map((p) => (
        <button
          key={p.cle}
          type="button"
          onClick={() => changer(p.cle)}
          className={cn(
            "rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors",
            choix === p.cle ? "border-avisdoc-ink bg-avisdoc-ink text-white" : "border-border bg-card text-muted-foreground hover:text-avisdoc-ink",
          )}
        >
          {p.label}
        </button>
      ))}
    </>
  );
}

/**
 * Sous la rangée de filtres : les deux dates (« Dates… »), sinon le rappel de la période retenue.
 * `note` : ce que la période filtre (« Date d'envoi de l'avis »…).
 */
export function LignePeriode({
  choix,
  dates,
  changerDates,
  plage,
  note,
  journees = false,
}: {
  choix: ChoixPeriode;
  dates: Plage;
  changerDates: (f: (d: Plage) => Plage) => void;
  plage: Plage;
  note?: string;
  /** Page de journées : sans borne de fin, les journées à venir comptent aussi. */
  journees?: boolean;
}) {
  if (choix === "dates") {
    return (
      <div className="-mt-2 mb-5 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
        <label className="inline-flex items-center gap-2">
          Du
          <input type="date" value={dates.debut ?? ""} onChange={(e) => changerDates((d) => ({ ...d, debut: e.target.value || null }))} className="rounded-full border border-border bg-card px-3 py-1.5 text-avisdoc-ink" />
        </label>
        <label className="inline-flex items-center gap-2">
          au
          <input type="date" value={dates.fin ?? ""} onChange={(e) => changerDates((d) => ({ ...d, fin: e.target.value || null }))} className="rounded-full border border-border bg-card px-3 py-1.5 text-avisdoc-ink" />
        </label>
        <span>Bornes incluses{note ? ` · ${note}` : ""}.</span>
      </div>
    );
  }
  if (!plage.debut && !plage.fin) return null;
  return (
    <p className="-mt-2 mb-5 text-[12.5px] text-muted-foreground">
      Période : {plage.debut ? `du ${jour(plage.debut)}` : "depuis le début"}
      {plage.fin ? ` au ${jour(plage.fin)}` : choix === "avenir" ? "" : journees ? " à aujourd'hui (et journées à venir)" : " à aujourd'hui"}
      {note ? ` · ${note}` : ""}.
    </p>
  );
}
