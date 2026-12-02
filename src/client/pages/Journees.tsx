// Espace client, deux onglets sur les mêmes données :
//   « Journées à venir » (vue avenir) : calendrier et journées à venir, avec leur fiche logistique ;
//   « Statistiques » (vue stats) : résultats des journées passées et rapport PDF d'une période.
import { useEffect, useMemo, useState } from "react";
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, Download, Loader2, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Card, Modal, PageHeader, SectionLabel } from "../../admin/components/ui";
import { FormulaireFiche } from "../../admin/components/FicheLogistique";
import { chargerGoogle } from "../lib/googleMaps";
import { cn } from "@/lib/utils";
import { bilanPeriode, journeesRepo, type JourneeClient, type ListeJournees, type Moyenne } from "../lib/journees";
import { contenuRapportClient } from "../lib/rapportClient";
import { champsFiges, ficheComplete, SEUIL_AIPD, type Fiche } from "../../../supabase/functions/_shared/fiche-logistique";

const JOURS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

const dateLongue = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const moisLong = (mois: string) =>
  new Date(`${mois}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
const capitale = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function decalerMois(mois: string, n: number): string {
  const [a, m] = mois.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Les 35 ou 42 cases du mois (lundi en premier), « » hors mois. */
function grille(mois: string): string[] {
  const [a, m] = mois.split("-").map(Number);
  const premier = new Date(Date.UTC(a, m - 1, 1));
  const decal = (premier.getUTCDay() + 6) % 7;
  const nb = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const cases: string[] = Array(decal).fill("");
  for (let j = 1; j <= nb; j++) cases.push(`${mois}-${String(j).padStart(2, "0")}`);
  while (cases.length % 7) cases.push("");
  return cases;
}

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

export function Journees({ clientNom, vue }: { clientNom: string; vue: "avenir" | "stats" }) {
  const [donnees, setDonnees] = useState<ListeJournees | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [mois, setMois] = useState(() => new Date().toISOString().slice(0, 7));
  const [jourChoisi, setJourChoisi] = useState<string | null>(null);
  const [edition, setEdition] = useState<JourneeClient | null>(null);
  const [occupe, setOccupe] = useState(false);
  // Période des résultats et du rapport (bornes incluses ; vide = sans borne).
  const [du, setDu] = useState("");
  const [au, setAu] = useState("");
  const [export_, setExport] = useState(false);

  const charger = (forcer = false) =>
    journeesRepo
      .liste(forcer)
      .then((d) => {
        setDonnees(d);
        // Le calendrier s'ouvre sur le mois de la prochaine journée.
        const prochaine = d.journees.find((j) => !j.passee);
        if (prochaine && !forcer) setMois(prochaine.date.slice(0, 7));
      })
      .catch((e: Error) => setErreur(e.message));
  useEffect(() => {
    void charger();
  }, []);

  const journees = useMemo(() => donnees?.journees ?? [], [donnees]);
  const aVenir = journees.filter((j) => !j.passee);
  const passees = journees.filter((j) => j.passee && (!du || j.date >= du) && (!au || j.date <= au)).reverse();
  const moyenne = donnees?.moyenne ?? null;

  async function telechargerRapport() {
    setExport(true);
    try {
      const { client, bilan, moyenne: m } = await bilanPeriode(du, au);
      const contenu = contenuRapportClient(client || clientNom, bilan, m);
      if (!contenu) {
        toast.error(`Rapport indisponible : il faut plus de ${SEUIL_AIPD} avis sur la période (${bilan.avis} pour le moment).`);
        return;
      }
      const { fabriquerPdfRapport } = await import("../../admin/pages/journees/rapportPdf");
      const url = URL.createObjectURL(await fabriquerPdfRapport(contenu));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${contenu.nomFichier}.pdf`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      toast.error((e as Error).message || "Rapport impossible pour le moment.");
    } finally {
      setExport(false);
    }
  }
  const parJour = useMemo(() => {
    const m = new Map<string, JourneeClient[]>();
    for (const j of journees) m.set(j.date, [...(m.get(j.date) ?? []), j]);
    return m;
  }, [journees]);
  const aujourdhui = donnees?.aujourdhui ?? new Date().toISOString().slice(0, 10);
  const listeJour = jourChoisi ? parJour.get(jourChoisi) ?? [] : [];

  const enregistrer = async (f: Fiche) => {
    if (!edition) return;
    setOccupe(true);
    try {
      await journeesRepo.enregistrerFiche(edition.cle, f);
      toast.success("Fiche logistique enregistrée. Merci !");
      setEdition(null);
      await charger(true);
    } catch (e) {
      toast.error((e as Error).message || "Enregistrement impossible.");
    } finally {
      setOccupe(false);
    }
  };

  const nbFichesAFaire = aVenir.filter((j) => !ficheComplete(j.fiche)).length;

  return (
    <div>
      <PageHeader
        title={vue === "avenir" ? "Journées à venir" : "Statistiques des journées"}
        subtitle={
          !donnees
            ? "Chargement…"
            : vue === "avenir"
              ? `${aVenir.length} journée${aVenir.length > 1 ? "s" : ""} à venir${nbFichesAFaire ? ` · ${nbFichesAFaire} fiche${nbFichesAFaire > 1 ? "s" : ""} logistique${nbFichesAFaire > 1 ? "s" : ""} à remplir` : " · fiches logistiques à jour"}`
              : `${passees.length} journée${passees.length > 1 ? "s" : ""} passée${passees.length > 1 ? "s" : ""}${du || au ? " sur la période" : ""} · comparées à la moyenne AvisDoc`
        }
      />

      {(erreur || donnees?.erreur) && (
        <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-[13px] text-amber-800">{erreur ?? donnees?.erreur}</p>
      )}

      {donnees && !journees.length && !donnees.erreur && (
        <Card className="px-6 py-10 text-center text-sm text-muted-foreground">
          Aucune journée de dépistage programmée pour {clientNom} pour le moment.
        </Card>
      )}

      {journees.length > 0 && vue === "avenir" && (
        <div className="flex flex-wrap items-start gap-5">
          {/* Calendrier */}
          <Card className="min-w-0 flex-[1_1_340px] p-5">
            <div className="mb-3 flex items-center justify-between">
              <button type="button" onClick={() => setMois((m) => decalerMois(m, -1))} aria-label="Mois précédent" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-avisdoc-ink">
                <ChevronLeft className="size-4" />
              </button>
              <div className="font-display text-[17px] font-semibold text-avisdoc-ink">{capitale(moisLong(mois))}</div>
              <button type="button" onClick={() => setMois((m) => decalerMois(m, 1))} aria-label="Mois suivant" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-avisdoc-ink">
                <ChevronRight className="size-4" />
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase text-muted-foreground">
              {JOURS.map((j) => <div key={j} className="py-1">{j}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {grille(mois).map((d, i) => {
                if (!d) return <div key={`v${i}`} />;
                const js = parJour.get(d);
                const passe = d < aujourdhui;
                return (
                  <button
                    key={d}
                    type="button"
                    disabled={!js}
                    onClick={() => setJourChoisi((x) => (x === d ? null : d))}
                    aria-label={js ? `${dateLongue(d)} : ${js.length} journée${js.length > 1 ? "s" : ""}` : undefined}
                    className={cn(
                      "aspect-square rounded-xl text-[13px] transition-colors",
                      !js && "text-muted-foreground/70",
                      js && !passe && "bg-avisdoc-teal font-bold text-white hover:brightness-95",
                      js && passe && "bg-avisdoc-ink/10 font-bold text-avisdoc-ink hover:bg-avisdoc-ink/20",
                      d === aujourdhui && !js && "ring-1 ring-avisdoc-ink/40",
                      jourChoisi === d && "ring-2 ring-avisdoc-coral ring-offset-1",
                    )}
                  >
                    {Number(d.slice(8))}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex gap-4 text-[11.5px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-avisdoc-teal" /> À venir</span>
              <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-avisdoc-ink/25" /> Passée</span>
            </div>
            {jourChoisi && (
              <div className="mt-4 border-t border-border pt-3">
                {listeJour.map((j) => (
                  <p key={j.cle} className="text-[13px] text-avisdoc-ink">
                    <span className="font-semibold">{capitale(dateLongue(j.date))}</span>
                    <span className="block text-muted-foreground">{j.lieu || "Lieu à préciser"}</span>
                  </p>
                ))}
              </div>
            )}
          </Card>

          <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-5">
            {/* À venir */}
            <Card className="p-5">
              <SectionLabel>À venir</SectionLabel>
              {!aVenir.length && <p className="mt-2 text-[13px] text-muted-foreground">Aucune journée à venir.</p>}
              <ul className="mt-2 divide-y divide-border">
                {aVenir.map((j) => {
                  const complete = ficheComplete(j.fiche);
                  return (
                    <li key={j.cle} className="flex flex-wrap items-center gap-3 py-3">
                      <CalendarDays className="size-5 shrink-0 text-avisdoc-teal" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] font-semibold text-avisdoc-ink">
                          {capitale(dateLongue(j.date))}
                          {j.fiche?.societeVisitee ? <span className="font-normal text-muted-foreground"> · chez {String(j.fiche.societeVisitee)}</span> : null}
                        </div>
                        <div className="flex items-center gap-1 text-[12.5px] text-muted-foreground">
                          <MapPin className="size-3.5 shrink-0" /> <span className="truncate">{j.lieu || "Lieu à préciser"}</span>
                        </div>
                      </div>
                      {complete ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11.5px] font-bold text-emerald-700">
                          <CheckCircle2 className="size-3.5" /> Fiche remplie
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11.5px] font-bold text-amber-800">
                          {j.fiche ? "Fiche incomplète" : "Fiche à remplir"}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setEdition(j)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold transition-[filter] hover:brightness-95",
                          complete ? "border border-border bg-card text-avisdoc-ink" : "bg-avisdoc-teal text-white",
                        )}
                      >
                        <ClipboardList className="size-4" /> {j.fiche ? "Modifier la fiche logistique" : "Remplir la fiche logistique"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>

          </div>
        </div>
      )}

      {journees.length > 0 && vue === "stats" && (
        <div className="flex flex-col gap-5">
            {/* Passées : résultats en tableau, moyenne AvisDoc en référence */}
            <Card className="p-5">
              <div className="flex flex-wrap items-end gap-3">
                <SectionLabel>Résultats des journées passées</SectionLabel>
                <div className="ml-auto flex flex-wrap items-end gap-2 text-[12.5px] text-muted-foreground">
                  <label>
                    Du
                    <input type="date" value={du} max={au || undefined} onChange={(e) => setDu(e.target.value)} className={CHAMP_DATE} />
                  </label>
                  <label>
                    au
                    <input type="date" value={au} min={du || undefined} onChange={(e) => setAu(e.target.value)} className={CHAMP_DATE} />
                  </label>
                  <button
                    type="button"
                    onClick={() => void telechargerRapport()}
                    disabled={export_}
                    className="inline-flex items-center gap-1.5 rounded-full bg-avisdoc-teal px-4 py-2 text-[12.5px] font-bold text-white hover:brightness-95 disabled:opacity-60"
                  >
                    {export_ ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Rapport PDF de la période
                  </button>
                </div>
              </div>
              {donnees?.erreurStats && <p className="mt-2 text-[12.5px] text-amber-800">{donnees.erreurStats}</p>}
              {!passees.length ? (
                <p className="mt-2 text-[13px] text-muted-foreground">Aucune journée passée{du || au ? " sur cette période" : ""}.</p>
              ) : (
                <TableauResultats journees={passees} moyenne={moyenne} />
              )}
            </Card>
        </div>
      )}

      {edition && (
        <Modal onClose={() => !occupe && setEdition(null)} width={760}>
          <div className="mb-4">
            <h2 className="font-display text-xl font-semibold text-avisdoc-ink">Fiche logistique</h2>
            <p className="text-[13px] text-muted-foreground">
              {capitale(dateLongue(edition.date))} · {edition.lieu || "lieu à préciser"} — transmise à l'infirmier(e) avant la journée. Merci de la compléter avec soin.
            </p>
          </div>
          <FormulaireFiche
            initiale={{
              ...(edition.fiche ?? { adresse: edition.lieu, salle: edition.salle, acces: edition.acces }),
              ...champsFiges(clientNom, edition.date),
            }}
            occupe={occupe}
            chargerGoogle={chargerGoogle}
            onEnregistrer={(f) => void enregistrer(f)}
            onAnnuler={() => setEdition(null)}
          />
        </Modal>
      )}
    </div>
  );
}

const CHAMP_DATE = "ml-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-[12.5px] text-avisdoc-ink outline-none focus:border-avisdoc-teal";

/** « 12 · 18 % » ; masqué (—) à SEUIL_AIPD avis ou moins. */
function Cellule({ n, total, masque }: { n: number; total: number; masque: boolean }) {
  if (masque) return <span className="text-muted-foreground">—</span>;
  return (
    <>
      <span className="font-semibold text-avisdoc-ink">{n}</span>
      <span className="text-muted-foreground"> · {pct(n, total)} %</span>
    </>
  );
}

/** Écart à la moyenne AvisDoc, en points. */
function Ecart({ p, reference }: { p: number; reference: number }) {
  const d = Math.round(p - reference);
  if (Math.abs(d) <= 1) return <span className="text-muted-foreground">= moyenne</span>;
  return <span className={d > 0 ? "text-[#C2571B]" : "text-avisdoc-teal"}>{d > 0 ? "+" : "−"}{Math.abs(d)} pt{Math.abs(d) > 1 ? "s" : ""}</span>;
}

function TableauResultats({ journees, moyenne }: { journees: JourneeClient[]; moyenne: Moyenne | null }) {
  const lignes = journees.filter((j) => j.stats);
  const tot = { avis: 0, renseignes: 0, consultation: 0, exerese: 0 };
  let detailles = 0;
  for (const j of lignes) {
    tot.avis += j.stats!.avis;
    const r = j.stats!.resultats;
    if (!r) continue;
    detailles++;
    tot.renseignes += r.nonIndispensable + r.consultation + r.exerese;
    tot.consultation += r.consultation;
    tot.exerese += r.exerese;
  }
  const th = "px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground";
  const td = "px-3 py-2.5 align-top";
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-border">
            <th className={th}>Date</th>
            <th className={th}>Lieu</th>
            <th className={cn(th, "text-right")}>Avis rendus</th>
            <th className={cn(th, "text-right")}>Consultations conseillées</th>
            <th className={cn(th, "text-right")}>Exérèses indispensables</th>
            <th className={cn(th, "text-right")}>Orientés vers un dermatologue</th>
          </tr>
        </thead>
        <tbody>
          {moyenne && (
            <tr className="border-b border-border bg-muted/50 text-[12.5px]">
              <td className={cn(td, "font-semibold text-avisdoc-ink")} colSpan={3}>
                Moyenne AvisDoc <span className="font-normal text-muted-foreground">(toutes les journées de dépistage)</span>
              </td>
              <td className={cn(td, "text-right")}>{Math.round(moyenne.pConsultation)} %</td>
              <td className={cn(td, "text-right")}>{Math.round(moyenne.pExerese)} %</td>
              <td className={cn(td, "text-right font-semibold")}>{Math.round(moyenne.pOrientation)} %</td>
            </tr>
          )}
          {lignes.map((j) => {
            const s = j.stats!;
            const r = s.resultats;
            const ren = r ? r.nonIndispensable + r.consultation + r.exerese : 0;
            const orient = r ? r.consultation + r.exerese : 0;
            return (
              <tr key={j.cle} className="border-b border-border">
                <td className={cn(td, "whitespace-nowrap font-semibold text-avisdoc-ink")}>{capitale(new Date(`${j.date}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }))}</td>
                <td className={cn(td, "text-muted-foreground")}>
                  {j.lieu}
                  {j.historique && <span className="ml-1.5 whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-[10.5px] font-semibold">avant la plateforme</span>}
                </td>
                <td className={cn(td, "text-right font-semibold text-avisdoc-ink")}>{s.avis}</td>
                <td className={cn(td, "text-right")}><Cellule n={r?.consultation ?? 0} total={ren} masque={!r || !ren} /></td>
                <td className={cn(td, "text-right")}><Cellule n={r?.exerese ?? 0} total={ren} masque={!r || !ren} /></td>
                <td className={cn(td, "text-right")}>
                  {r && ren ? (
                    <>
                      <span className="font-semibold text-avisdoc-ink">{pct(orient, ren)} %</span>
                      {moyenne && <div className="text-[11.5px]"><Ecart p={(orient / ren) * 100} reference={moyenne.pOrientation} /></div>}
                    </>
                  ) : (
                    <span className="text-[11.5px] text-muted-foreground" title={`Résultats affichés au-delà de ${SEUIL_AIPD} avis`}>
                      {s.avis ? `masqué (≤ ${SEUIL_AIPD} avis)` : "—"}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        {lignes.length > 1 && (
          <tfoot>
            <tr className="bg-muted/30">
              <td className={cn(td, "font-semibold text-avisdoc-ink")} colSpan={2}>Total {lignes.length} journées</td>
              <td className={cn(td, "text-right font-semibold text-avisdoc-ink")}>{tot.avis}</td>
              <td className={cn(td, "text-right")}><Cellule n={tot.consultation} total={tot.renseignes} masque={!tot.renseignes} /></td>
              <td className={cn(td, "text-right")}><Cellule n={tot.exerese} total={tot.renseignes} masque={!tot.renseignes} /></td>
              <td className={cn(td, "text-right")}>
                {tot.renseignes ? (
                  <>
                    <span className="font-semibold text-avisdoc-ink">{pct(tot.consultation + tot.exerese, tot.renseignes)} %</span>
                    {moyenne && <div className="text-[11.5px]"><Ecart p={((tot.consultation + tot.exerese) / tot.renseignes) * 100} reference={moyenne.pOrientation} /></div>}
                  </>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
      {detailles < lignes.length && (
        <p className="mt-2 text-[11.5px] text-muted-foreground">
          Les résultats d'une journée de {SEUIL_AIPD} avis ou moins ne sont pas affichés (protection des données) ; le total porte sur les journées affichées. Le rapport PDF de la période les inclut au-delà de {SEUIL_AIPD} avis au total.
        </p>
      )}
    </div>
  );
}
