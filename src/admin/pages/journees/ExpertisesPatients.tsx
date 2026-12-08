// Expertises, nouveau format (décembre 2026) : diagnostic préliminaire, patients (sexe, âge,
// département), photos, ce qui revient dans les réponses des requis, requérants reliés à leur compte
// requerants.avisdoc.fr. Tout en agrégé ; au-delà de 10 dossiers seulement (règle de l'AIPD).
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Card, SectionLabel } from "../../components/ui";
import NomPro from "../../components/NomPro";
import { enJournee, MOTIF_MASQUE, resultatsVisibles, SEUIL_AIPD, type Expertise } from "../../lib/expertises";
import { pourResultats } from "../../lib/masquage";
import { diagnostics, expressionsFrequentes, lesionsCitees, parRequerant, photos, profilPatients, type CompteRequerant } from "../../lib/patients";
import { reqRepo } from "../../req/reqRepo";
import { Barres } from "./Expertises";
import { jour, nombre, pct } from "./commun";

const Titre = ({ children, aide }: { children: React.ReactNode; aide?: React.ReactNode }) => (
  <>
    <h2 className="font-display text-lg font-semibold text-avisdoc-ink">{children}</h2>
    {aide && <p className="mb-4 mt-0.5 text-[12.5px] text-muted-foreground">{aide}</p>}
  </>
);
const Masque = () => <p className="text-sm text-muted-foreground">{MOTIF_MASQUE}</p>;

/** Diagnostic préliminaire des demandes de consultation ou d'exérèse (statistique principale, avec les recommandations). */
export function CarteDiagnostic({ liste }: { liste: Expertise[] }) {
  const res = useMemo(() => pourResultats(liste), [liste]);
  const d = useMemo(() => diagnostics(res), [res]);
  const renseignes = d.parts.filter((p) => p.cle !== "Non renseigné");
  return (
    <Card className="p-[22px]">
      <Titre
        aide={
          <>
            Dossiers qui demandent une consultation ou une exérèse ({nombre(d.total)}). Renseigné pour {nombre(d.renseignes)} d'entre eux ({pct(d.renseignes, d.total)} %)
            {d.depuis && <>, saisi depuis le {jour(d.depuis.slice(0, 10))}</>} : les pourcentages portent sur les dossiers renseignés.
          </>
        }
      >
        Diagnostic préliminaire
      </Titre>
      {!resultatsVisibles(d.renseignes) ? (
        <Masque />
      ) : (
        <>
          <Barres parts={renseignes} total={d.renseignes} />
          <table className="mt-5 w-full text-left text-[12.5px]">
            <thead>
              <tr className="text-muted-foreground">
                <th className="py-1 font-semibold">Recommandation</th>
                <th className="py-1 text-right font-semibold">Carcinome (CA)</th>
                <th className="py-1 text-right font-semibold">Mélanome (ML)</th>
                <th className="py-1 text-right font-semibold">Non concerné</th>
                <th className="py-1 text-right font-semibold">Non renseigné</th>
              </tr>
            </thead>
            <tbody>
              {d.parIssue.map((l) => (
                <tr key={l.issue} className="border-t border-border text-avisdoc-ink">
                  <td className="py-1.5 font-semibold">{l.issue === "exerese" ? "Exérèse indispensable" : "Consultation conseillée"}</td>
                  {l.parts.map((p) => (
                    <td key={p.cle} className="py-1.5 text-right">{nombre(p.nombre)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Card>
  );
}

/** Patients distincts : sexe, âge, département. */
export function CartePatients({ liste }: { liste: Expertise[] }) {
  const p = useMemo(() => profilPatients(liste), [liste]);
  const [tousDeps, setTousDeps] = useState(false);
  if (p.patients <= SEUIL_AIPD) return null;
  const deps = tousDeps ? p.departements : p.departements.slice(0, 10);
  return (
    <Card className="p-[22px]">
      <Titre aide={<>{nombre(p.patients)} patients distincts ({nombre(liste.length)} dossiers) : un patient vu plusieurs fois compte une fois. Âge à la date de l'avis{p.ageMedian !== null && <>, médian {p.ageMedian} ans</>}.</>}>
        Patients
      </Titre>
      <div className="grid gap-6 md:grid-cols-3">
        <div>
          <SectionLabel>Sexe</SectionLabel>
          <div className="mt-3"><Barres parts={p.sexe} total={p.patients} /></div>
        </div>
        <div>
          <SectionLabel>Âge</SectionLabel>
          <div className="mt-3"><Barres parts={p.ages.filter((x) => x.nombre)} total={p.patients} /></div>
        </div>
        <div>
          <SectionLabel>Département du patient</SectionLabel>
          <div className="mt-3"><Barres parts={deps} total={p.patients} /></div>
          {p.departements.length > 10 && (
            <button type="button" onClick={() => setTousDeps((x) => !x)} className="mt-3 text-[12.5px] font-semibold text-avisdoc-ink underline-offset-2 hover:underline">
              {tousDeps ? "Les 10 premiers" : `Les ${p.departements.length} départements`}
            </button>
          )}
        </div>
      </div>
    </Card>
  );
}

/** Photos par patient et par zone du corps. */
export function CartePhotos({ liste }: { liste: Expertise[] }) {
  const ph = useMemo(() => photos(liste), [liste]);
  if (ph.dossiers <= SEUIL_AIPD) return null;
  const fmt = (x: number | null) => (x === null ? "—" : x.toLocaleString("fr-FR", { maximumFractionDigits: 1 }));
  return (
    <Card className="p-[22px]">
      <Titre aide={<>{nombre(ph.photos)} photos : {fmt(ph.parDossier)} par dossier, {fmt(ph.parPatient)} par patient en moyenne.</>}>Photos</Titre>
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <SectionLabel>Patients selon leur nombre de photos</SectionLabel>
          <div className="mt-3"><Barres parts={ph.repartition.map((x) => ({ ...x, cle: `${x.cle} photo${x.cle === "1" ? "" : "s"}` }))} total={ph.patients} /></div>
        </div>
        <div>
          <SectionLabel>Photos par zone du corps</SectionLabel>
          <div className="mt-3 max-h-[340px] overflow-auto pr-1"><Barres parts={ph.zones} total={ph.photos} /></div>
          <p className="mt-4 text-[12px] font-semibold text-muted-foreground">Patients photographiés sur la zone</p>
          <table className="mt-1 w-full text-[12px]">
            <tbody>
              {ph.zones.slice(0, 6).map((z) => (
                <tr key={z.cle} className="border-t border-border">
                  <td className="py-1 text-avisdoc-ink">{z.cle}</td>
                  <td className="py-1 text-right text-muted-foreground">{nombre(ph.patientsParZone.get(z.cle) ?? 0)} patients</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}

/** Ce qui revient dans les réponses des requis. */
export function CarteReponses({ liste }: { liste: Expertise[] }) {
  const res = useMemo(() => pourResultats(liste), [liste]);
  const lesions = useMemo(() => lesionsCitees(res), [res]);
  const expressions = useMemo(() => expressionsFrequentes(res, 30, Math.max(3, Math.round(res.length / 200))), [res]);
  const [vue, setVue] = useState<"lesions" | "expressions">("lesions");
  if (!lesions.reponses) return null;
  return (
    <Card className="p-[22px]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <Titre
          aide={
            vue === "lesions"
              ? <>Dossiers dont la réponse cite la lésion ({nombre(lesions.reponses)} réponses lues). Une lésion citée peut l'être pour l'écarter (« pas de signe de mélanome »).</>
              : <>Expressions de 1 à 3 mots, comptées une fois par dossier, sans les mots courants.</>
          }
        >
          Ce qui revient dans les réponses
        </Titre>
        <div className="flex gap-1.5">
          {(["lesions", "expressions"] as const).map((v) => (
            <button key={v} type="button" onClick={() => setVue(v)} className={`rounded-full border px-3 py-1 text-[12.5px] font-semibold ${vue === v ? "border-avisdoc-ink bg-avisdoc-ink text-white" : "border-border bg-card text-avisdoc-ink"}`}>
              {v === "lesions" ? "Lésions citées" : "Expressions"}
            </button>
          ))}
        </div>
      </div>
      {!resultatsVisibles(lesions.reponses) ? (
        <Masque />
      ) : vue === "lesions" ? (
        <Barres parts={lesions.parts} total={lesions.reponses} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {expressions.map((x) => (
            <span key={x.expression} className="rounded-full bg-muted px-3 py-1 text-[12.5px] text-avisdoc-ink" title={`${nombre(x.dossiers)} dossiers`}>
              {x.expression} <span className="text-muted-foreground">· {nombre(x.dossiers)}</span>
            </span>
          ))}
        </div>
      )}
    </Card>
  );
}

let comptesEnCache: Promise<Map<string, CompteRequerant>> | null = null;
/** Comptes requerants.avisdoc.fr, par e-mail (vide si la liste n'est pas lisible). */
function comptesRequerants(): Promise<Map<string, CompteRequerant>> {
  comptesEnCache ??= reqRepo
    .list()
    .then((l) => new Map(l.filter((r) => r.email).map((r) => [r.email.trim().toLowerCase(), { id: r.id, nom: `${r.prenom} ${r.nom}`.trim() }])))
    .catch(() => {
      comptesEnCache = null;
      return new Map();
    });
  return comptesEnCache;
}

/** Avis par requérant, relié à son compte requerants.avisdoc.fr. */
export function TableRequerants({ liste }: { liste: Expertise[] }) {
  const [comptes, setComptes] = useState<Map<string, CompteRequerant> | null>(null);
  const [tous, setTous] = useState(false);
  useEffect(() => {
    void comptesRequerants().then(setComptes);
  }, []);
  const lignes = useMemo(() => parRequerant(liste, comptes ?? new Map(), enJournee), [liste, comptes]);
  const relies = lignes.filter((l) => l.compte).length;
  const vues = tous ? lignes : lignes.slice(0, 15);
  return (
    <Card className="mb-6 overflow-hidden">
      <div className="border-b border-border px-5 py-3.5">
        <SectionLabel>Par requérant</SectionLabel>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          {nombre(lignes.length)} requérants{comptes && <> · {nombre(relies)} reliés à leur compte requerants.avisdoc.fr par leur e-mail</>}.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-[13px]">
          <thead>
            <tr className="text-[11.5px] text-muted-foreground">
              <th className="px-5 py-2.5 font-semibold">Requérant</th>
              <th className="px-3 py-2.5 text-right font-semibold">Avis</th>
              <th className="px-3 py-2.5 text-right font-semibold">Patients</th>
              <th className="px-3 py-2.5 text-right font-semibold">En journée</th>
              <th className="px-5 py-2.5 font-semibold">Dernier avis</th>
            </tr>
          </thead>
          <tbody>
            {vues.map((l) => (
              <tr key={l.email} className="border-t border-border">
                <td className="px-5 py-2">
                  {l.compte ? (
                    <Link to={`/requerants/${l.compte.id}`} className="font-semibold text-avisdoc-ink hover:underline">
                      <NomPro nom={l.compte.nom} />
                    </Link>
                  ) : (
                    <span className="text-muted-foreground" title="Pas de compte requerants.avisdoc.fr avec cet e-mail">
                      <NomPro nom={l.email} /> · sans compte
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-right">{nombre(l.avis)}</td>
                <td className="px-3 py-2 text-right">{nombre(l.patients)}</td>
                <td className="px-3 py-2 text-right">{nombre(l.enJournee)}</td>
                <td className="px-5 py-2 text-muted-foreground">{l.dernier ? jour(l.dernier.slice(0, 10)) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lignes.length > 15 && (
        <button type="button" onClick={() => setTous((x) => !x)} className="w-full border-t border-border px-5 py-2.5 text-left text-[12.5px] font-semibold text-avisdoc-ink hover:bg-muted">
          {tous ? "Les 15 premiers" : `Les ${lignes.length} requérants`}
        </button>
      )}
    </Card>
  );
}
