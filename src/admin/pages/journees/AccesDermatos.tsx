// Statistiques › Journées : accès aux dermatologues depuis le lieu des journées.
// Pour chaque journée (une par regroupement), le temps de trajet jusqu'au dermatologue le plus proche
// et la distance moyenne des 5 plus proches (fichier RPPS, API Routes) : médiane, moyenne, répartition,
// journées les plus isolées. Calcul en lot pour les lieux pas encore calculés (une fois par lieu).

import { useEffect, useMemo, useState } from "react";
import { Car, Loader2 } from "lucide-react";
import { Card, SectionLabel } from "../../components/ui";
import { cn } from "@/lib/utils";
import { blocsJournees, type JourneeDepistage } from "../../lib/journees";
import { cleDe, useFichesLogistiques } from "../../data/logistiqueRepo";
import { calculerLieu, cleLieu, lieuxCalcules, type LigneLieu } from "./DermatosProches";
import { jour } from "./commun";

const duree = (min: number | null | undefined) => {
  if (min == null) return "—";
  const m = Math.round(min);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
};
const mediane = (v: number[]) => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

const TRANCHES: [string, (m: number) => boolean][] = [
  ["< 15 min", (m) => m < 15],
  ["15 à 30 min", (m) => m >= 15 && m < 30],
  ["30 à 45 min", (m) => m >= 30 && m < 45],
  ["45 à 60 min", (m) => m >= 45 && m < 60],
  ["≥ 1 h", (m) => m >= 60],
];

export default function AccesDermatos({ journees }: { journees: JourneeDepistage[] }) {
  const fiches = useFichesLogistiques();
  const [lieux, setLieux] = useState<Map<string, LigneLieu> | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [progres, setProgres] = useState<string | null>(null);

  const recharger = () => lieuxCalcules().then(setLieux).catch((e: Error) => setErreur(e.message));
  useEffect(() => {
    void recharger();
  }, []);

  // Une journée par regroupement (même client, même ville, jours consécutifs), avec son adresse.
  const lignes = useMemo(
    () =>
      blocsJournees(journees).map((b) => {
        const j = b.journees[0];
        const adresse = String(fiches.get(cleDe(j))?.fiche?.adresse || j.lieu || "").trim();
        return { j, adresse, res: adresse ? lieux?.get(cleLieu(adresse)) : undefined };
      }),
    [journees, fiches, lieux],
  );
  const calculees = lignes.filter((l) => l.res?.premier_min != null);
  const temps = calculees.map((l) => l.res!.premier_min!);
  const aCalculer = [...new Map(lignes.filter((l) => l.adresse && !l.res).map((l) => [cleLieu(l.adresse), l.adresse])).values()];
  const isolees = [...calculees].sort((a, b) => b.res!.premier_min! - a.res!.premier_min!).slice(0, 5);
  const moyKm5 = calculees.map((l) => l.res!.moyenne_km).filter((x): x is number => x != null);

  const toutCalculer = async () => {
    let erreurs = 0;
    for (const [i, adresse] of aCalculer.entries()) {
      setProgres(`Calcul ${i + 1}/${aCalculer.length} : ${adresse}`);
      try {
        await calculerLieu(adresse);
      } catch {
        erreurs++;
      }
    }
    setProgres(erreurs ? `Terminé : ${erreurs} lieu(x) introuvable(s) ou en erreur.` : "Terminé.");
    await recharger();
  };
  const enCours = !!progres?.startsWith("Calcul");

  return (
    <Card className="mb-6 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-5 py-3">
        <SectionLabel>Accès aux dermatologues depuis le lieu des journées</SectionLabel>
        {lieux && aCalculer.length > 0 && (
          <button type="button" disabled={enCours} onClick={() => void toutCalculer()}
            className="inline-flex items-center gap-1.5 rounded-full bg-avisdoc-teal px-3.5 py-1.5 text-[12.5px] font-bold text-white hover:brightness-95 disabled:opacity-60">
            {enCours ? <Loader2 className="size-4 animate-spin" /> : <Car className="size-4" />} Calculer pour {aCalculer.length} lieu{aCalculer.length > 1 ? "x" : ""}
          </button>
        )}
      </div>
      <div className="px-5 py-4">
        {erreur && <p className="text-[12.5px] text-amber-800">{erreur}</p>}
        {progres && <p className="mb-3 truncate text-[12px] text-muted-foreground">{progres}</p>}
        {!lieux && !erreur && <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Chargement…</p>}
        {lieux && (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <Chiffre valeur={duree(mediane(temps))} label="temps médian jusqu'au 1er dermatologue" fort />
              <Chiffre valeur={duree(temps.length ? temps.reduce((s, x) => s + x, 0) / temps.length : null)} label="temps moyen jusqu'au 1er dermatologue" />
              <Chiffre valeur={moyKm5.length ? `${Math.round(moyKm5.reduce((s, x) => s + x, 0) / moyKm5.length)} km` : "—"} label="distance moyenne des 5 plus proches" />
              <Chiffre valeur={`${calculees.length}/${lignes.length}`} label="journées calculées" />
            </div>

            {temps.length > 0 && (
              <div className="mt-5">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">Temps jusqu'au 1er dermatologue</div>
                <div className="flex flex-col gap-1.5">
                  {TRANCHES.map(([libelle, test]) => {
                    const n = temps.filter(test).length;
                    const p = Math.round((n / temps.length) * 100);
                    return (
                      <div key={libelle} className="flex items-center gap-3 text-[12.5px]">
                        <span className="w-24 shrink-0 text-muted-foreground">{libelle}</span>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div className={cn("h-full rounded-full", libelle === "≥ 1 h" ? "bg-avisdoc-coral" : "bg-avisdoc-teal")} style={{ width: `${p}%` }} />
                        </div>
                        <span className="w-24 shrink-0 text-right font-semibold text-avisdoc-ink">{n} · {p} %</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {isolees.length > 0 && (
              <div className="mt-5">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">Journées les plus éloignées d'un dermatologue</div>
                <table className="w-full text-[12.5px]">
                  <tbody>
                    {isolees.map(({ j, adresse, res }) => (
                      <tr key={j.id} className="border-b border-border last:border-0">
                        <td className="w-24 py-1.5 pr-3 font-semibold text-avisdoc-ink">{jour(j.date)}</td>
                        <td className="py-1.5 pr-3">
                          <span className="font-semibold text-avisdoc-ink">{j.client}</span>
                          <span className="block text-[11.5px] text-muted-foreground">{adresse}</span>
                        </td>
                        <td className="whitespace-nowrap py-1.5 text-right font-semibold text-avisdoc-ink">
                          {res?.estime ? "≈ " : ""}{duree(res?.premier_min)} · {Math.round(res?.premier_km ?? 0)} km
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {calculees.some((l) => l.res?.estime) && (
              <p className="mt-3 text-[11px] text-muted-foreground">≈ : temps estimé (API Routes indisponible lors du calcul).</p>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

function Chiffre({ valeur, label, fort = false }: { valeur: string; label: string; fort?: boolean }) {
  return (
    <div className="rounded-xl bg-muted/50 px-3.5 py-3">
      <div className={cn("font-display font-semibold text-avisdoc-ink", fort ? "text-[26px]" : "text-[22px]")}>{valeur}</div>
      <div className="text-[11.5px] text-muted-foreground">{label}</div>
    </div>
  );
}
