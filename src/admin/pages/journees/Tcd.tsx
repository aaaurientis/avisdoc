// Statistiques › Tableau croisé : TCD sur les expertises (données du CSV des expertises, avec le
// nombre de photos de chaque dossier). Lignes, colonnes et mesure au choix ; export CSV du tableau.
// Règle de l'AIPD : une case croisant un résultat dermatologique n'est montrée qu'au-delà de 10 dossiers.

import { useMemo, useState } from "react";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { Card, PageHeader } from "../../components/ui";
import { chargerExpertises, useExpertisesStats, useJournees } from "../../data/journeesStore";
import { cleJournee, dansLaPeriode, MOTIF_MASQUE, type Expertise, type PeriodeExpertises } from "../../lib/expertises";
import { affichageStats, pourResultats } from "../../lib/masquage";
import { croiser, DIMENSIONS, MESURES, texteCase, versCsv, type Contexte, type Mesure } from "../../lib/tcd";
import { nomPro } from "../../components/NomPro";
import NomPro from "../../components/NomPro";
import { cn } from "@/lib/utils";
import { boutonCls, jour, nombre, selectCls } from "./commun";

const PERIODES: { cle: PeriodeExpertises; label: string }[] = [
  { cle: "12m", label: "12 mois" },
  { cle: "24m", label: "24 mois" },
  { cle: "annee", label: "Cette année" },
  { cle: "tout", label: "Tout" },
];

const libelleMois = (k: string) => (/^\d{4}-\d{2}$/.test(k) ? new Date(`${k}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "short", year: "numeric" }) : k);

export default function Tcd() {
  const { statut, source, expertises, index } = useExpertisesStats();
  const { extraction } = useJournees();
  const resultats = affichageStats().resultatsDermato;
  const dimensions = useMemo(() => DIMENSIONS.filter((d) => resultats || !d.resultat), [resultats]);
  const [periode, setPeriode] = useState<PeriodeExpertises>("12m");
  const [cleLignes, setCleLignes] = useState("mois");
  const [cleColonnes, setCleColonnes] = useState("photos");
  const [mesure, setMesure] = useState<Mesure>("dossiers");

  const lignes = dimensions.find((d) => d.cle === cleLignes) ?? dimensions[0];
  const colonnes = dimensions.find((d) => d.cle === cleColonnes && d.cle !== lignes.cle) ?? null;

  // Client et lieu de chaque expertise faite en journée (journées historiques comprises).
  const ctx = useMemo<Contexte>(() => {
    const clientDe = new Map<string, string>();
    const lieuDe = new Map<string, string>();
    for (const j of extraction?.journees ?? []) {
      for (const e of index.get(cleJournee(j)) ?? []) {
        clientDe.set(e.id, j.client);
        lieuDe.set(e.id, j.lieu);
      }
    }
    return { clientDe, lieuDe };
  }, [extraction, index]);

  const liste = useMemo<Expertise[]>(() => {
    const l = dansLaPeriode(expertises, periode);
    // Résultats dermatologiques : sans les requis masqués (Réglages › Statistiques).
    return lignes.resultat || colonnes?.resultat ? pourResultats(l) : l;
  }, [expertises, periode, lignes, colonnes]);
  const x = useMemo(() => croiser(liste, lignes, colonnes, mesure, ctx), [liste, lignes, colonnes, mesure, ctx]);
  const multi = !!colonnes;
  const masquage = !!(lignes.resultat || colonnes?.resultat);

  const libelle = (d: typeof lignes | null, k: string) => (d?.cle === "mois" ? libelleMois(k) : k);
  const celluleNom = (d: typeof lignes | null, k: string) => (d?.nom ? <NomPro nom={k} vide="Requis masqué" /> : libelle(d, k));

  const exporter = () => {
    const nomL = (k: string) => (lignes.nom ? nomPro(k) : libelle(lignes, k));
    const csv = versCsv({ ...x, colonnes: x.colonnes }, mesure, lignes.label, nomL);
    const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `AvisDoc - TCD expertises - ${MESURES.find((m) => m.cle === mesure)?.label} - ${lignes.label}${colonnes ? ` x ${colonnes.label}` : ""}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const choix = (valeur: string, changer: (v: string) => void, options: { cle: string; label: string }[], aria: string, aucun?: string) => (
    <select value={valeur} onChange={(e) => changer(e.target.value)} className={selectCls} aria-label={aria}>
      {aucun !== undefined && <option value="">{aucun}</option>}
      {options.map((o) => (
        <option key={o.cle} value={o.cle}>
          {o.label}
        </option>
      ))}
    </select>
  );

  return (
    <div>
      <PageHeader
        title="Tableau croisé"
        subtitle={source ? `Expertises — extraction du ${jour(source.date)} (${source.nom}), avec le nombre de photos par dossier` : "Expertises"}
        action={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={exporter} disabled={statut !== "pret" || !x.lignes.length} className={boutonCls}>
              <Download className="size-4" /> Exporter le tableau
            </button>
            <button type="button" onClick={() => void chargerExpertises()} disabled={statut !== "pret"} className={boutonCls}>
              {statut !== "pret" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Actualiser
            </button>
          </div>
        }
      />

      <Card className="mb-4 p-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-[13px] text-avisdoc-ink">
          <label className="flex items-center gap-2">
            Lignes {choix(lignes.cle, setCleLignes, dimensions, "Lignes")}
          </label>
          <label className="flex items-center gap-2">
            Colonnes {choix(colonnes?.cle ?? "", setCleColonnes, dimensions.filter((d) => d.cle !== lignes.cle), "Colonnes", "(aucune)")}
          </label>
          <label className="flex items-center gap-2">
            Valeur {choix(mesure, (v) => setMesure(v as Mesure), MESURES, "Valeur")}
          </label>
          <div className="flex flex-wrap gap-1">
            {PERIODES.map((p) => (
              <button
                key={p.cle}
                type="button"
                onClick={() => setPeriode(p.cle)}
                className={cn("rounded-full border px-3 py-1 text-[12.5px]", periode === p.cle ? "border-avisdoc-ink bg-avisdoc-ink text-white" : "border-border bg-card")}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setCleLignes(colonnes?.cle ?? lignes.cle);
              setCleColonnes(colonnes ? lignes.cle : "");
            }}
            disabled={!colonnes}
            className="rounded-full border border-border bg-card px-3 py-1 text-[12.5px] disabled:opacity-50"
          >
            ⇄ Inverser
          </button>
        </div>
      </Card>

      {statut !== "pret" ? (
        <Card className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Lecture des expertises…
        </Card>
      ) : !x.lignes.length ? (
        <Card className="p-6 text-sm text-muted-foreground">Aucune expertise sur cette période.</Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full border-collapse text-[13px] tabular-nums">
            <thead>
              <tr className="bg-avisdoc-ink text-white">
                <th className="sticky left-0 bg-avisdoc-ink px-3 py-2 text-left font-semibold">
                  {lignes.label}
                  {colonnes && <span className="font-normal opacity-70"> \ {colonnes.label}</span>}
                </th>
                {x.colonnes.map((c) => (
                  <th key={c} className="whitespace-nowrap px-3 py-2 text-right font-semibold">
                    {celluleNom(colonnes, c)}
                  </th>
                ))}
                {multi && <th className="px-3 py-2 text-right font-semibold">Total</th>}
              </tr>
            </thead>
            <tbody>
              {x.lignes.map((l, i) => (
                <tr key={l} className={cn("border-b border-border", i % 2 && "bg-muted/40")}>
                  <td className="sticky left-0 whitespace-nowrap bg-inherit px-3 py-1.5">{celluleNom(lignes, l)}</td>
                  {x.colonnes.map((c) => {
                    const k = x.cases.get(`${l}\u0000${c}`);
                    return (
                      <td key={c} className="px-3 py-1.5 text-right" title={k?.masquee ? MOTIF_MASQUE : k ? `${nombre(k.dossiers)} dossier${k.dossiers > 1 ? "s" : ""}` : undefined}>
                        {texteCase(k, mesure)}
                      </td>
                    );
                  })}
                  {multi && <td className="px-3 py-1.5 text-right font-semibold">{texteCase(x.totalLigne.get(l), mesure)}</td>}
                </tr>
              ))}
              <tr className="border-t-2 border-avisdoc-ink font-semibold">
                <td className="sticky left-0 bg-card px-3 py-2">Total</td>
                {x.colonnes.map((c) => (
                  <td key={c} className="px-3 py-2 text-right">
                    {texteCase(x.totalColonne.get(c), mesure)}
                  </td>
                ))}
                {multi && <td className="px-3 py-2 text-right">{texteCase(x.total, mesure)}</td>}
              </tr>
            </tbody>
          </table>
        </Card>
      )}

      <p className="mt-3 text-[12px] text-muted-foreground">
        {nombre(liste.length)} dossiers sur la période. Nombre de photos : liens de photos du dossier (colonnes files.N.URL), connus depuis le nouveau format
        de l'extraction (décembre 2026) ; « n.d. » quand aucun dossier de la case ne les a.
        {masquage && ` Recommandation et diagnostic : une case de 10 dossiers ou moins est masquée (« — », règle de l'AIPD), et les requis masqués dans les réglages sont retirés.`}
      </p>
    </div>
  );
}
