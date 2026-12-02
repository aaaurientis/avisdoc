// Espace client › Journées : le calendrier des journées de dépistage, les journées à venir
// (avec leur fiche logistique à remplir) et les journées passées (avec leurs chiffres).
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Card, Modal, PageHeader } from "../../admin/components/ui";
import {
  Badge, BTN_SECONDAIRE, DeuxColonnes, Indicateur, ProchaineAction, Section, TEINTE, Vide,
} from "../../admin/components/gabarit";
import { FormulaireFiche } from "../../admin/components/FicheLogistique";
import { cn } from "@/lib/utils";
import { journeesRepo, type JourneeClient, type ListeJournees } from "../lib/journees";
import { champsFiges, ficheComplete, SEUIL_AIPD, type Fiche } from "../../../supabase/functions/_shared/fiche-logistique";

const JOURS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

const dateLongue = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const moisLong = (mois: string) =>
  new Date(`${mois}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
const dateCourte = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
const jourSemaine = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
/** « aujourd'hui », « demain », « dans 12 jours ». */
function dans(iso: string, aujourdhui: string): string {
  const n = Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${aujourdhui}T12:00:00Z`)) / 86_400_000);
  if (n <= 0) return "aujourd'hui";
  if (n === 1) return "demain";
  return `dans ${n} jours`;
}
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

export function Journees({ clientNom }: { clientNom: string }) {
  const [donnees, setDonnees] = useState<ListeJournees | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [mois, setMois] = useState(() => new Date().toISOString().slice(0, 7));
  const [jourChoisi, setJourChoisi] = useState<string | null>(null);
  const [edition, setEdition] = useState<JourneeClient | null>(null);
  const [occupe, setOccupe] = useState(false);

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
  const passees = journees.filter((j) => j.passee).reverse();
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
  const prochaineAFaire = aVenir.find((j) => !ficheComplete(j.fiche));
  const prochaine = aVenir[0];
  const avisTotal = passees.reduce((n, j) => n + (j.stats?.avis ?? 0), 0);
  const parMois = useMemo(() => {
    const m = new Map<string, JourneeClient[]>();
    for (const j of aVenir) m.set(j.date.slice(0, 7), [...(m.get(j.date.slice(0, 7)) ?? []), j]);
    return [...m.entries()];
  }, [aVenir]);

  return (
    <div className="flex flex-col gap-5 [&>*:first-child]:mb-0">
      <PageHeader
        title="Journées de dépistage"
        subtitle={
          donnees
            ? `${aVenir.length} à venir · ${passees.length} passée${passees.length > 1 ? "s" : ""}${nbFichesAFaire ? ` · ${nbFichesAFaire} fiche${nbFichesAFaire > 1 ? "s" : ""} logistique${nbFichesAFaire > 1 ? "s" : ""} à remplir` : ""}`
            : "Chargement…"
        }
      />

      {(erreur || donnees?.erreur) && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-[13px] text-amber-800">{erreur ?? donnees?.erreur}</p>
      )}

      {donnees && !journees.length && !donnees.erreur && (
        <Card className="px-6 py-10 text-center text-sm text-muted-foreground">
          Aucune journée de dépistage programmée pour {clientNom} pour le moment.
        </Card>
      )}

      {journees.length > 0 && (
        <>
          {prochaineAFaire && (
            <ProchaineAction
              surtitre="À faire"
              titre={`${nbFichesAFaire} fiche${nbFichesAFaire > 1 ? "s" : ""} logistique${nbFichesAFaire > 1 ? "s" : ""} à remplir`}
              detail={`La plus proche : ${dateLongue(prochaineAFaire.date)}${prochaineAFaire.lieu ? `, ${prochaineAFaire.lieu}` : ""}. Elle est transmise à l'infirmier(e) avant la journée.`}
              bouton={{ label: "Remplir la prochaine fiche", onClick: () => setEdition(prochaineAFaire), icone: <ClipboardList className="size-4" /> }}
            />
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Indicateur
              carte
              titre="Prochaine journée"
              valeur={prochaine ? capitale(dateCourte(prochaine.date)) : "—"}
              detail={prochaine ? `${dans(prochaine.date, aujourdhui)}${prochaine.lieu ? ` · ${prochaine.lieu}` : ""}` : "Aucune programmée"}
            />
            <Indicateur
              carte
              titre="Fiches logistiques"
              valeur={`${aVenir.length - nbFichesAFaire} / ${aVenir.length}`}
              progression={aVenir.length ? pct(aVenir.length - nbFichesAFaire, aVenir.length) : 100}
              alerte={nbFichesAFaire > 0}
              detail={nbFichesAFaire ? `${nbFichesAFaire} à remplir` : "Toutes remplies"}
            />
            <Indicateur carte titre="Journées réalisées" valeur={String(passees.length)} detail={passees[0] ? `Dernière : ${dateCourte(passees[0].date)}` : "Aucune pour l'instant"} />
            <Indicateur carte titre="Avis rendus au total" valeur={String(avisTotal)} detail="sur l'ensemble des journées passées" />
          </div>

          <DeuxColonnes
            largeurLaterale={340}
            principale={<>
              <Section titre={`À venir (${aVenir.length})`}>
                {!aVenir.length && <Vide>Aucune journée à venir.</Vide>}
                <div className="flex flex-col gap-4">
                  {parMois.map(([m, js]) => (
                    <div key={m}>
                      <div className="mb-1.5 text-[12px] font-semibold text-muted-foreground">{capitale(moisLong(m))}</div>
                      <ul className="divide-y divide-border/70 rounded-xl border border-border">
                        {js.map((j) => {
                          const complete = ficheComplete(j.fiche);
                          return (
                            <li key={j.cle} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3.5 py-3">
                              <DateBloc iso={j.date} />
                              <div className="min-w-0 flex-1">
                                <div className="text-[14px] font-semibold text-avisdoc-ink">
                                  {capitale(jourSemaine(j.date))} <span className="font-normal text-muted-foreground">· {dans(j.date, aujourdhui)}</span>
                                </div>
                                <div className="flex items-center gap-1 text-[12.5px] text-muted-foreground">
                                  <MapPin className="size-3.5 shrink-0" />
                                  <span className="truncate">
                                    {j.lieu || "Lieu à préciser"}
                                    {j.fiche?.societeVisitee ? ` · chez ${String(j.fiche.societeVisitee)}` : ""}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-between max-sm:pl-16">
                              {complete ? (
                                <Badge className={TEINTE.ok}><CheckCircle2 className="mr-1 inline size-3.5 align-[-2px]" />Fiche remplie</Badge>
                              ) : (
                                <Badge className={TEINTE.attente}>{j.fiche ? "Fiche incomplète" : "Fiche à remplir"}</Badge>
                              )}
                              <button
                                type="button"
                                onClick={() => setEdition(j)}
                                aria-label={`${j.fiche ? "Modifier la fiche logistique" : "Remplir la fiche logistique"} du ${dateLongue(j.date)}`}
                                className={complete ? BTN_SECONDAIRE : cn(BTN_SECONDAIRE, "border-avisdoc-teal/40 text-avisdoc-teal hover:bg-avisdoc-teal/5")}
                              >
                                <ClipboardList className="size-4" /> {j.fiche ? "Modifier" : "Remplir"}
                              </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              </Section>

              <Section titre={`Comptes rendus des journées (${passees.length})`}>
                {donnees?.erreurStats && <p className="mb-3 text-[12.5px] text-amber-800">{donnees.erreurStats}</p>}
                {!passees.length && <Vide>Aucune journée passée. Le compte rendu de chaque journée apparaîtra ici.</Vide>}
                <div className="flex flex-col gap-3">
                  {passees.map((j) => <CompteRendu key={j.cle} j={j} />)}
                </div>
              </Section>
            </>}
            laterale={
              <Section titre="Calendrier">
                <div className="mb-2 flex items-center justify-between">
                  <button type="button" onClick={() => setMois((m) => decalerMois(m, -1))} aria-label="Mois précédent" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-avisdoc-ink">
                    <ChevronLeft className="size-4" />
                  </button>
                  <div className="text-[15px] font-bold text-avisdoc-ink">{capitale(moisLong(mois))}</div>
                  <button type="button" onClick={() => setMois((m) => decalerMois(m, 1))} aria-label="Mois suivant" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-avisdoc-ink">
                    <ChevronRight className="size-4" />
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-1 text-center text-[10.5px] font-semibold uppercase text-muted-foreground">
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
                          "aspect-square rounded-full text-[12.5px] transition-colors",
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
                  <div className="mt-4 flex flex-col gap-2 border-t border-border pt-3">
                    {listeJour.map((j) => (
                      <p key={j.cle} className="text-[13px] text-avisdoc-ink">
                        <span className="font-semibold">{capitale(dateLongue(j.date))}</span>
                        <span className="block text-muted-foreground">{j.lieu || "Lieu à préciser"}</span>
                      </p>
                    ))}
                  </div>
                )}
              </Section>
            }
          />
        </>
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
            onEnregistrer={(f) => void enregistrer(f)}
            onAnnuler={() => setEdition(null)}
          />
        </Modal>
      )}
    </div>
  );
}

const TONS = [
  { cle: "nonIndispensable", label: "Consultation non indispensable", barre: "bg-emerald-500", point: "bg-emerald-500" },
  { cle: "consultation", label: "Consultation conseillée", barre: "bg-amber-400", point: "bg-amber-400" },
  { cle: "exerese", label: "Exérèse indispensable", barre: "bg-avisdoc-coral", point: "bg-avisdoc-coral" },
] as const;

/** Bloc date (jour de la semaine, quantième, mois). */
function DateBloc({ iso, passee = false }: { iso: string; passee?: boolean }) {
  const d = new Date(`${iso}T12:00:00`);
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex w-12 shrink-0 flex-col items-center rounded-xl py-1.5 leading-none",
        passee ? "bg-muted text-avisdoc-ink" : "bg-avisdoc-teal/10 text-avisdoc-teal",
      )}
    >
      <span className="text-[10px] font-bold uppercase tracking-wide">{d.toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "")}</span>
      <span className="mt-1 text-[19px] font-bold">{d.getDate()}</span>
      <span className="mt-0.5 text-[10px] font-semibold uppercase">{d.toLocaleDateString("fr-FR", { month: "short" }).replace(".", "")}</span>
    </div>
  );
}

/** Compte rendu d'une journée passée : avis rendus, répartition des recommandations, délai. */
function CompteRendu({ j }: { j: JourneeClient }) {
  const s = j.stats;
  return (
    <article className="rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <DateBloc iso={j.date} passee />
        <div className="min-w-0 flex-1">
          <h3 className="font-sans text-[14px] font-semibold text-avisdoc-ink">{capitale(dateLongue(j.date))}</h3>
          <div className="flex items-center gap-1 text-[12.5px] text-muted-foreground">
            <MapPin className="size-3.5 shrink-0" /> <span className="truncate">{j.lieu || "Lieu non précisé"}</span>
          </div>
        </div>
        {s && (
          <div className="flex gap-6">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">Avis rendus</div>
              <div className="text-[22px] font-bold leading-tight text-avisdoc-ink">{s.avis}</div>
            </div>
            {s.delaiMedianH !== null && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">Délai de réponse</div>
                <div className="text-[22px] font-bold leading-tight text-avisdoc-ink">
                  {Math.round(s.delaiMedianH)} h <span className="text-[12px] font-medium text-muted-foreground">médiane</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {!s && <p className="mt-3 text-[13px] text-muted-foreground">Compte rendu en cours de préparation.</p>}
      {s && s.avis === 0 && <p className="mt-3 text-[13px] text-muted-foreground">Aucun avis rendu pour cette journée.</p>}
      {s && s.avis > 0 && !s.resultats && (
        <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-[12.5px] text-muted-foreground">
          {`Résultats non affichés (${SEUIL_AIPD} dossiers ou moins) pour préserver l'anonymat des participants.`}
        </p>
      )}
      {s && s.resultats && s.avis > 0 && (
        <div className="mt-4">
          <div className="text-[12px] font-semibold text-muted-foreground">Recommandations rendues</div>
          <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-muted" role="img"
               aria-label={TONS.map((t) => `${t.label} : ${pct(s.resultats![t.cle], s.avis)} %`).join(", ")}>
            {TONS.map((t) => (
              <div key={t.cle} className={t.barre} style={{ width: `${(s.resultats![t.cle] / s.avis) * 100}%` }} />
            ))}
          </div>
          <ul className="mt-3 grid gap-2 sm:grid-cols-3">
            {TONS.map((t) => (
              <li key={t.cle} className="flex items-start gap-2">
                <span className={cn("mt-1 size-2.5 shrink-0 rounded-full", t.point)} aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-[12.5px] text-muted-foreground">{t.label}</div>
                  <div className="text-[13.5px] text-avisdoc-ink">
                    <span className="font-bold">{`${pct(s.resultats![t.cle], s.avis)} %`}</span>
                    <span className="text-muted-foreground">{` · ${s.resultats![t.cle]} avis`}</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}
