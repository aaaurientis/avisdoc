// Espace client › Journées : le calendrier des journées de dépistage, les journées à venir
// (avec leur fiche logistique à remplir) et les journées passées (avec leurs chiffres).
import { useEffect, useMemo, useState } from "react";
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Card, Modal, PageHeader, SectionLabel } from "../../admin/components/ui";
import { FormulaireFiche } from "../../admin/components/FicheLogistique";
import { chargerGoogle } from "../lib/googleMaps";
import { cn } from "@/lib/utils";
import { journeesRepo, type JourneeClient, type ListeJournees } from "../lib/journees";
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

  return (
    <div>
      <PageHeader
        title="Journées de dépistage"
        subtitle={
          donnees
            ? `${aVenir.length} à venir · ${passees.length} passée${passees.length > 1 ? "s" : ""}${nbFichesAFaire ? ` · ${nbFichesAFaire} fiche${nbFichesAFaire > 1 ? "s" : ""} logistique${nbFichesAFaire > 1 ? "s" : ""} à remplir` : ""}`
            : "Chargement…"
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

      {journees.length > 0 && (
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

            {/* Passées */}
            <Card className="p-5">
              <SectionLabel>Journées passées</SectionLabel>
              {donnees?.erreurStats && <p className="mt-2 text-[12.5px] text-amber-800">{donnees.erreurStats}</p>}
              {!passees.length && <p className="mt-2 text-[13px] text-muted-foreground">Aucune journée passée.</p>}
              <ul className="mt-2 divide-y divide-border">
                {passees.map((j) => (
                  <li key={j.cle} className="py-3">
                    <div className="text-[14px] font-semibold text-avisdoc-ink">{capitale(dateLongue(j.date))}</div>
                    <div className="text-[12.5px] text-muted-foreground">{j.lieu}</div>
                    {j.stats && (
                      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
                        <Chiffre label="Avis rendus" valeur={String(j.stats.avis)} />
                        {j.stats.resultats ? (
                          <>
                            <Chiffre label="Consultation non indispensable" valeur={`${pct(j.stats.resultats.nonIndispensable, j.stats.avis)} %`} />
                            <Chiffre label="Consultation conseillée" valeur={`${pct(j.stats.resultats.consultation, j.stats.avis)} %`} />
                            <Chiffre label="Exérèse indispensable" valeur={`${pct(j.stats.resultats.exerese, j.stats.avis)} %`} />
                          </>
                        ) : (
                          j.stats.avis > 0 && (
                            <Chiffre label="Résultats" valeur={`non affichés (${SEUIL_AIPD} dossiers ou moins)`} />
                          )
                        )}
                        {j.stats.delaiMedianH !== null && <Chiffre label="Délai médian de réponse" valeur={`${Math.round(j.stats.delaiMedianH)} h`} />}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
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

function Chiffre({ label, valeur }: { label: string; valeur: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">{label}</div>
      <div className="text-[13.5px] font-semibold text-avisdoc-ink">{valeur}</div>
    </div>
  );
}
