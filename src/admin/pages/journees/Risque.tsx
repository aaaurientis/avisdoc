// Statistiques › Zones à risque — taux de détection normalisé par département (étape 1 de
// docs/heatmap-risque.md), secteur du public (étape 2), puis extrapolation à toutes les communes
// d'après leur profil INSEE et carte par commune (étapes 3 et 4). Les avis rendus en journée sont rattachés au lieu de leur journée
// (localisé par l'API Adresse, cache partagé avec la carte) ; un modèle retire l'effet du
// dermatologue et de la saison ; chaque département reçoit un ratio observé / attendu lissé.
// Nouveau format (déc. 2026) : le modèle corrige aussi le profil du patient (âge, sexe, interrogatoire),
// et les départements peuvent être ceux de résidence des patients, avis hors journée compris.

import { useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Card, SectionLabel } from "../../components/ui";
import { useExpertisesStats, useJournees, useRegles } from "../../data/journeesStore";
import { registreClients, registreEnCache, type RegistreClient } from "../../data/typologiesRepo";
import { estClientDirect, secteurDuClient, SECTEURS, type Secteur } from "../../lib/secteurs";
import { cleJournee, issueDe, MASQUE, MOTIF_MASQUE, resultatsVisibles } from "../../lib/expertises";
import { affichageStats } from "../../lib/masquage";
import { aujourdhuiISO, type JourneeDepistage } from "../../lib/journees";
import { analyserZones, DEPARTEMENTS, type AvisZone, type Indicateur, type Modele, type ResultatZone } from "../../lib/risque";
import { facteursPatient, REFERENCES_RISQUE } from "../../lib/patients";
import { distancesDermato, extrapoler, indexerCommunes, type Commune, type Extrapolation } from "../../lib/extrapolation";
import { chargerFrance, contoursDepartements, toutesLesCommunes, type Departement } from "../../data/communesRepo";
import { NB_DEPARTEMENTS, tousLesLieux } from "../../data/rppsDermatosRepo";
import { accords, REGISTRES_MELANOME, tauxBrut, tauxStandardise, valider } from "../../lib/registres";
import CarteCommunes from "./CarteCommunes";
import { cn } from "@/lib/utils";
import NomPro from "../../components/NomPro";
import { boutonCls, CadreJournees, nombre, pct } from "./commun";
import { clePoint, useLieux } from "./lieux";

const INDICATEURS: { cle: Indicateur; label: string; aide: string }[] = [
  { cle: "exerese", label: "Exérèse", aide: "avis qui recommandent une exérèse" },
  { cle: "orientation", label: "Exérèse + consultation", aide: "avis qui orientent vers un dermatologue (exérèse ou consultation)" },
];

type Periode = "tout" | "24m" | "12m";
type SourceAvis = "journees" | "patients";

const PERIODES: { cle: Periode; label: string }[] = [
  { cle: "tout", label: "Tout" },
  { cle: "24m", label: "24 mois" },
  { cle: "12m", label: "12 mois" },
];

const moisAvant = (n: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() - n);
  return aujourdhuiISO(d);
};

/** Couleur d'un ratio : bleu en dessous de 1, rouge au-dessus (échelle logarithmique, bornée à ×0,5 – ×2). */
function couleurRatio(r: number): string {
  const t = Math.max(-1, Math.min(1, Math.log2(r)));
  const mix = (a: number[], b: number[], k: number) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
  const neutre = [236, 236, 236];
  const c = t < 0 ? mix(neutre, [12, 120, 200], -t) : mix(neutre, [214, 60, 40], t);
  return `rgb(${c.join(",")})`;
}

const fmt = (x: number) => x.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function Risque() {
  return (
    <CadreJournees titre="Zones à risque">
      <Contenu />
    </CadreJournees>
  );
}

function Contenu() {
  const { extraction } = useJournees();
  const { index, statut, expertises } = useExpertisesStats();
  const [indicateur, setIndicateur] = useState<Indicateur>("orientation");
  const [periode, setPeriode] = useState<Periode>("tout");
  // Nouveau format : profil du patient (âge, sexe, interrogatoire) et département de résidence.
  const avecProfil = useMemo(() => expertises.some((e) => e.interrogatoire), [expertises]);
  const [profil, setProfil] = useState(true);
  const [source, setSource] = useState<SourceAvis>("journees");
  const corriger = avecProfil && profil;
  const parDepPatient = avecProfil && source === "patients";

  const { typologieDe, rapprochementDe } = useRegles();

  // Registre des clients Qonto (secteur) : en cache 30 jours ; « Recalculer » le relit et relance le calcul.
  const [registre, setRegistre] = useState(registreEnCache);
  const [calcul, setCalcul] = useState<"" | "en-cours" | "erreur">("");
  const recalculer = (forcer: boolean) => {
    setCalcul("en-cours");
    registreClients(forcer)
      .then((r) => {
        setRegistre(r);
        setCalcul("");
      })
      .catch(() => setCalcul("erreur"));
  };

  // Profil des communes (INSEE) et dermatologues (RPPS) : lus une fois par session.
  const [communes, setCommunes] = useState<Commune[] | null>(null);
  const [erreurCommunes, setErreurCommunes] = useState("");
  const [dermatos, setDermatos] = useState<{ lat: number; lng: number }[]>([]);
  const [chargement, setChargement] = useState<{ fait: number; total: number; nom: string; erreurs: { code: string; message: string }[] } | null>(null);
  const [departements, setDepartements] = useState<Departement[]>([]);
  const lireCommunes = (forcer = false) =>
    toutesLesCommunes(forcer)
      .then(setCommunes)
      .catch((e) => setErreurCommunes((e as Error).message));
  useEffect(() => {
    lireCommunes();
    contoursDepartements()
      .then(setDepartements)
      .catch(() => setDepartements([]));
    tousLesLieux()
      .then((l) => setDermatos(l.filter((d) => d.lat !== null && d.lng !== null) as { lat: number; lng: number }[]))
      .catch(() => setDermatos([]));
  }, []);
  /** Calcul global : charge les communes des départements (manquants, ou tous), puis relit. */
  const chargerCommunes = async (tous: boolean) => {
    setChargement({ fait: 0, total: 1, nom: "", erreurs: [] });
    setErreurCommunes("");
    try {
      const erreurs = await chargerFrance((fait, total, nom, e) => setChargement({ fait, total, nom, erreurs: [...e] }), !tous);
      // Relire d'abord : le message d'erreur doit rester affiché après.
      await lireCommunes(true);
      if (erreurs.length) {
        const causes = [...new Set(erreurs.map((e) => e.message))].slice(0, 3).join(" ; ");
        setErreurCommunes(`Départements non chargés : ${erreurs.map((e) => e.code).join(", ")} — ${causes}.`);
      }
    } catch (e) {
      setErreurCommunes((e as Error).message);
    } finally {
      setChargement(null);
    }
  };
  const toutRecalculer = () => {
    recalculer(true);
    void chargerCommunes(false);
  };
  useEffect(() => {
    if (!registre) recalculer(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const parId = useMemo(() => new Map((registre?.clients ?? []).map((c) => [c.id, c])), [registre]);
  /** Le secteur du public d'un client de l'extraction, et ce qui l'a décidé. */
  const secteurDe = useMemo(() => {
    const cache = new Map<string, { secteur: Secteur; direct: boolean; registre: RegistreClient | null; typologie: string | null }>();
    return (client: string) => {
      let x = cache.get(client);
      if (!x) {
        const t = typologieDe(client);
        const r = rapprochementDe(client);
        const info = r ? parId.get(r.affectation.qonto_client_id) ?? null : null;
        const direct = estClientDirect(t);
        x = {
          secteur: secteurDuClient(client, direct, info && { siren: info.siren ?? "", naf: info.naf, natureJuridique: info.nature_juridique }),
          direct,
          registre: info,
          typologie: t?.nom ?? null,
        };
        cache.set(client, x);
      }
      return x;
    };
  }, [typologieDe, rapprochementDe, parId]);

  const toutes = useMemo(() => extraction?.journees ?? [], [extraction]);
  const journees = useMemo(() => {
    const borne = periode === "tout" ? "" : moisAvant(periode === "12m" ? 12 : 24);
    return toutes.filter((j) => j.date && j.date >= borne && (index.get(cleJournee(j))?.length ?? 0) > 0);
  }, [toutes, index, periode]);

  // Les lieux à localiser : un par client et par lieu des journées qui ont des avis.
  const points = useMemo(() => [...new Map(journees.map((j) => [clePoint(j.lieu, j.client), { lieu: j.lieu, client: j.client }])).values()], [journees]);
  const { coords, enCours } = useLieux(points, toutes);

  const donnees = useMemo(() => {
    const vus = new Set<string>();
    const avis: AvisZone[] = [];
    const lieux: { lat: number; lng: number; dep?: string }[] = [];
    let horsZone = 0;
    let nonRenseignes = 0;
    for (const j of journees as JourneeDepistage[]) {
      const c = coords[clePoint(j.lieu, j.client)];
      for (const e of index.get(cleJournee(j)) ?? []) {
        if (vus.has(e.id)) continue;
        vus.add(e.id);
        const issue = issueDe(e);
        if (!issue) {
          nonRenseignes++;
          continue;
        }
        if (!c?.dep) {
          horsZone++;
          continue;
        }
        const date = e.date || e.envoi || j.date;
        const mois = Number(date.slice(5, 7)) || null;
        avis.push({
          zone: c.dep,
          requis: e.requis || j.requis || "(inconnu)",
          mois,
          secteur: secteurDe(j.client).secteur,
          ...(corriger ? { facteurs: facteursPatient(e) } : {}),
          positif: indicateur === "exerese" ? issue === "exerese" : issue !== "non-indispensable",
        });
        lieux.push(c);
      }
    }
    return { avis, lieux, horsZone, nonRenseignes };
  }, [journees, coords, index, indicateur, secteurDe, corriger]);

  /** Tous les avis (en journée ou non), rangés par département de résidence du patient. */
  const donneesPatients = useMemo(() => {
    if (!parDepPatient) return null;
    const borne = periode === "tout" ? "" : moisAvant(periode === "12m" ? 12 : 24);
    const avis: AvisZone[] = [];
    let sansDep = 0;
    let nonRenseignes = 0;
    for (const e of expertises) {
      if (e.envoi.slice(0, 10) < borne) continue;
      const issue = issueDe(e);
      if (!issue) {
        nonRenseignes++;
        continue;
      }
      if (!e.departementPatient || !DEPARTEMENTS[e.departementPatient]) {
        sansDep++;
        continue;
      }
      avis.push({
        zone: e.departementPatient,
        requis: e.requis || "(inconnu)",
        mois: Number(e.envoi.slice(5, 7)) || null,
        ...(corriger ? { facteurs: facteursPatient(e) } : {}),
        positif: indicateur === "exerese" ? issue === "exerese" : issue !== "non-indispensable",
      });
    }
    return { avis, sansDep, nonRenseignes };
  }, [parDepPatient, expertises, periode, indicateur, corriger]);

  const avisRetenus = donneesPatients?.avis ?? donnees.avis;
  const analyse = useMemo(() => (avisRetenus.length ? analyserZones(avisRetenus) : null), [avisRetenus]);

  // Étapes 3 et 4 : avis rattachés à leur commune, puis extrapolation à toutes les communes.
  const indexCommunes = useMemo(() => (communes?.length ? indexerCommunes(communes) : null), [communes]);
  const distances = useMemo(() => (communes?.length ? distancesDermato(communes, dermatos) : new Map<string, number>()), [communes, dermatos]);
  const extrapolation = useMemo(() => {
    if (!communes?.length || !indexCommunes || !donnees.avis.length) return null;
    const avisCommunes: AvisZone[] = [];
    donnees.avis.forEach((a, i) => {
      const l = donnees.lieux[i];
      const code = indexCommunes.localiser(l.lat, l.lng, l.dep);
      if (code) avisCommunes.push({ ...a, zone: code });
    });
    if (!avisCommunes.length) return null;
    const zones = analyserZones(avisCommunes).zones;
    return extrapoler(communes, new Map(zones.map((z) => [z.zone, { avis: z.avis, observes: z.observes, attendus: z.attendus }])), distances);
  }, [communes, indexCommunes, distances, donnees]);
  const visibles = affichageStats().resultatsDermato;

  if (statut !== "pret") {
    return (
      <Card className="flex items-center gap-2 p-5 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Chargement des expertises…
      </Card>
    );
  }
  if (!visibles) {
    return <Card className="p-5 text-sm text-muted-foreground">Les résultats dermatologiques sont masqués (Admin › Réglages › Statistiques).</Card>;
  }

  const positifs = avisRetenus.filter((a) => a.positif).length;
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {INDICATEURS.map((i) => (
          <Bouton key={i.cle} actif={indicateur === i.cle} onClick={() => setIndicateur(i.cle)} titre={i.aide}>
            {i.label}
          </Bouton>
        ))}
        <span className="mx-1 h-5 w-px bg-border" />
        {PERIODES.map((p) => (
          <Bouton key={p.cle} actif={periode === p.cle} onClick={() => setPeriode(p.cle)}>
            {p.label}
          </Bouton>
        ))}
        {avecProfil && (
          <>
            <span className="mx-1 h-5 w-px bg-border" />
            <Bouton actif={source === "journees"} onClick={() => setSource("journees")} titre="Avis rendus en journée, au lieu de la journée (carte par commune)">
              En journée · lieu
            </Bouton>
            <Bouton actif={source === "patients"} onClick={() => setSource("patients")} titre="Tous les avis, hors journée compris, au département de résidence du patient">
              Tous · département du patient
            </Bouton>
            <span className="mx-1 h-5 w-px bg-border" />
            <Bouton actif={profil} onClick={() => setProfil((x) => !x)} titre="Corriger l'attendu par l'âge, le sexe et l'interrogatoire du patient (antécédents, phototype, immunodépression)">
              {profil ? "✓ " : ""}Profil des patients corrigé
            </Bouton>
          </>
        )}
        <button type="button" onClick={toutRecalculer} disabled={calcul === "en-cours" || !!chargement} className={cn(boutonCls, "ml-auto")}
          title="Calcul global : relit le secteur des clients (annuaire des entreprises), charge le profil INSEE des communes qui manquent, puis relance le modèle">
          {calcul === "en-cours" || chargement ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Recalculer
        </button>
        {enCours > 0 && (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> localisation de {enCours} lieu{enCours > 1 ? "x" : ""}…
          </span>
        )}
      </div>

      <Card className="mb-6 p-5 text-[13px] text-muted-foreground">
        <p>
          <strong className="text-avisdoc-ink">Ratio normalisé</strong> : avis positifs observés ÷ attendus dans le département, à dermatologues et
          saisons égaux{corriger ? <>, <strong className="text-avisdoc-ink">et à profil de patients égal</strong> (âge, sexe, interrogatoire)</> : ""}.{" "}
          <strong className="text-avisdoc-ink">1,30</strong> = 30 % d'avis positifs de plus qu'attendu. Le ratio lissé ramène les
          départements à peu d'avis vers la moyenne ; l'intervalle est à 90 %.
          {avecProfil && !corriger && " Sans correction du profil, un département aux patients plus âgés ressort davantage : utile pour choisir où faire une journée, pas pour parler d'un effet du lieu."}
        </p>
        <p className="mt-2">
          {donneesPatients ? (
            <>
              {nombre(donneesPatients.avis.length)} avis retenus, hors journée compris ({nombre(positifs)} positifs, {pct(positifs, donneesPatients.avis.length)} %) ·{" "}
              {nombre(donneesPatients.nonRenseignes)} sans recommandation · {nombre(donneesPatients.sansDep)} sans département du patient. La carte par commune reste
              celle des journées.
            </>
          ) : (
            <>
              {nombre(donnees.avis.length)} avis en journée retenus ({nombre(positifs)} positifs, {pct(positifs, donnees.avis.length)} %) ·{" "}
              {nombre(donnees.nonRenseignes)} sans recommandation · {nombre(donnees.horsZone)} au lieu non localisé · hors journée : non comptés.
            </>
          )}
          {analyse && (
            <>
              {" "}Avis dans un département servi par au moins deux dermatologues : <strong className={cn(analyse.chevauchement < 0.5 && "text-avisdoc-coral")}>{pct(Math.round(analyse.chevauchement * 1000), 1000)} %</strong>
              {analyse.chevauchement < 0.5 && " — prudence : effet du dermatologue et effet de la zone se séparent mal."}
            </>
          )}
        </p>
      </Card>

      {analyse ? (
        <>
          <CarteRisque
            communes={communes}
            extrapolation={extrapolation}
            lieux={donnees.lieux}
            departements={departements}
            chargement={chargement}
            erreur={erreurCommunes}
            charger={chargerCommunes}
          />
          <TableZones zones={analyse.zones} titre={parDepPatient ? "Départements de résidence des patients" : undefined} />
          {corriger && <TableFacteurs modele={analyse.modele} avis={avisRetenus} />}
          <ValidationExterne zones={analyse.zones} communes={communes} extrapolation={extrapolation} />
          {!parDepPatient && <TableSecteurs effets={analyse.modele.secteurs} avis={donnees.avis} />}
          <TableRequis effets={analyse.modele.requis} avis={avisRetenus} />
          <TableClients clients={[...new Set(journees.map((j) => j.client))]} secteurDe={secteurDe} le={registre?.le ?? null} erreur={calcul === "erreur"} />
        </>
      ) : (
        <Card className="p-5 text-sm text-muted-foreground">{enCours ? "Localisation des lieux en cours…" : "Aucun avis en journée avec une recommandation sur cette période."}</Card>
      )}
    </>
  );
}

function Bouton({ actif, onClick, titre, children }: { actif: boolean; onClick: () => void; titre?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={titre}
      onClick={onClick}
      className={cn(
        "rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors",
        actif ? "border-avisdoc-ink bg-avisdoc-ink text-white" : "border-border bg-card text-muted-foreground hover:text-avisdoc-ink",
      )}
    >
      {children}
    </button>
  );
}

type Mode = "charge" | "risque" | "registres";

/** Incidence des registres rapportée à la moyenne, par département (échelle ×0,75 – ×1,33). */
const REGISTRE_PAR_DEP = (() => {
  const moy = REGISTRES_MELANOME.reduce((s, g) => s + tauxStandardise(g), 0) / REGISTRES_MELANOME.length;
  return new Map(REGISTRES_MELANOME.map((g) => [g.dep, { g, ratio: tauxStandardise(g) / moy }]));
})();
const couleurRegistre = (r: number) => couleurRatio(2 ** (Math.log(r) / Math.log(4 / 3)));

/** Charge : 9 classes de même effectif, du plus clair au plus foncé. */
const PALETTE_CHARGE = ["#fff3d4", "#fde0a5", "#fdc276", "#fb9d50", "#f4743a", "#e44d2c", "#c62f22", "#9c1a17", "#6d0f10"];
/** Risque : ratio arrondi au cinquième de puissance de 2 (11 classes de ×0,5 à ×2). */
const classeRisque = (r: number) => couleurRatio(2 ** (Math.round(Math.max(-1, Math.min(1, Math.log2(r))) * 5) / 5));

const km = (d: number | null) => (d === null ? "—" : `${d.toLocaleString("fr-FR", { maximumFractionDigits: d < 10 ? 1 : 0 })} km`);

/**
 * Carte par commune : charge (choix des journées) ou risque extrapolé. Sans profil des communes, propose
 * le calcul global (chargement INSEE par département).
 */
function CarteRisque({
  communes,
  extrapolation,
  lieux,
  departements,
  chargement,
  erreur,
  charger,
}: {
  communes: Commune[] | null;
  extrapolation: Extrapolation | null;
  lieux: { lat: number; lng: number }[];
  departements: Departement[];
  chargement: { fait: number; total: number; nom: string; erreurs: { code: string; message: string }[] } | null;
  erreur: string;
  charger: (tous: boolean) => void;
}) {
  const [mode, setMode] = useState<Mode>("charge");
  const p = extrapolation?.predictions;

  // Seuils des classes de charge (communes de métropole).
  const seuils = useMemo(() => {
    if (!p) return [];
    const v = [...p.values()].map((x) => x.charge).filter((x) => x > 0).sort((a, b) => a - b);
    return PALETTE_CHARGE.slice(1).map((_, k) => v[Math.floor(((k + 1) * v.length) / PALETTE_CHARGE.length)] ?? Infinity);
  }, [p]);
  const classeCharge = (x: number) => seuils.findIndex((s) => x < s) === -1 ? PALETTE_CHARGE.length - 1 : seuils.findIndex((s) => x < s);

  const couleur = useMemo(
    () => (c: Commune) => {
      const x = p?.get(c.code);
      if (!x) return null;
      if (mode === "registres") {
        const r = REGISTRE_PAR_DEP.get(c.dep);
        return r ? couleurRegistre(r.ratio) : null;
      }
      if (mode === "risque") return classeRisque(x.risque);
      return x.charge > 0 ? PALETTE_CHARGE[classeCharge(x.charge)] : null;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p, mode, seuils],
  );
  const infobulle = (c: Commune) => {
    const x = p?.get(c.code);
    if (mode === "registres") {
      const r = REGISTRE_PAR_DEP.get(c.dep);
      if (!r) return ["Département sans registre des cancers"];
      return [
        `Registre ${r.g.nom} (${r.g.periode})`,
        `Mélanome : ${fmt(tauxStandardise(r.g))} cas / 100 000 à âge égal (×${fmt(r.ratio)} la moyenne)`,
        `${fmt(tauxBrut(r.g))} cas / 100 000 en brut`,
        x ? `Modèle AvisDoc pour cette commune : risque ×${fmt(x.risque)}` : "",
      ].filter(Boolean);
    }
    if (!x) return ["Pas de données"];
    const lignes = [
      `${nombre(Math.round(c.pop15 ?? c.population ?? 0))} habitants de 15 ans ou plus`,
      `Risque ×${fmt(x.risque)} · charge ${classeCharge(x.charge) + 1}/${PALETTE_CHARGE.length}`,
      `Premier dermatologue : ${km(x.distanceKm)} à vol d'oiseau`,
    ];
    if (x.observe) lignes.push(resultatsVisibles(x.observe.avis) ? `Journées AvisDoc ici : ${nombre(x.observe.avis)} avis` : "Journées AvisDoc ici (effectif masqué)");
    return lignes;
  };

  const prioritaires = useMemo(() => {
    if (!p || !communes) return [];
    return communes
      .filter((c) => c.dep.length === 2)
      .map((c) => ({ c, x: p.get(c.code)! }))
      .filter((l) => l.x)
      .sort((a, b) => b.x.charge - a.x.charge)
      .slice(0, 15);
  }, [p, communes]);

  const enTete = (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
      <div className="flex items-center gap-2">
        <SectionLabel>Carte par commune</SectionLabel>
        {extrapolation && (
          <>
            <Bouton actif={mode === "charge"} onClick={() => setMode("charge")} titre="15 ans ou plus × risque × éloignement du dermatologue : où une journée sert le plus">
              Charge (choix des journées)
            </Bouton>
            <Bouton actif={mode === "risque"} onClick={() => setMode("risque")} titre="Risque relatif par personne dépistée, à dermatologue et saison égaux">
              Risque
            </Bouton>
            <Bouton actif={mode === "registres"} onClick={() => setMode("registres")} titre="Incidence du mélanome à âge égal mesurée par les registres des cancers (Francim 2018-2022), 17 départements">
              Registres
            </Bouton>
          </>
        )}
      </div>
      {extrapolation && (
        <span className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
          {mode === "registres" ? (
            <>
              ×0,75
              <span className="h-2.5 w-28 rounded-full" style={{ background: `linear-gradient(to right, ${couleurRegistre(0.75)}, ${couleurRegistre(1)}, ${couleurRegistre(4 / 3)})` }} />
              ×1,33 · gris : sans registre
            </>
          ) : mode === "risque" ? (
            <>
              ×0,5
              <span className="h-2.5 w-28 rounded-full" style={{ background: `linear-gradient(to right, ${couleurRatio(0.5)}, ${couleurRatio(1)}, ${couleurRatio(2)})` }} />
              ×2
            </>
          ) : (
            <>
              faible
              <span className="flex h-2.5 w-28 overflow-hidden rounded-full">
                {PALETTE_CHARGE.map((c) => (
                  <span key={c} className="h-full flex-1" style={{ background: c }} />
                ))}
              </span>
              forte
            </>
          )}
          · point : lieu de journée
        </span>
      )}
    </div>
  );

  if (chargement || !communes?.length) {
    return (
      <Card className="mb-6 overflow-hidden">
        {enTete}
        <div className="p-5 text-[13px] text-muted-foreground">
          {chargement ? (
            <div className="flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" />
              Profil INSEE des communes : {chargement.nom || "lecture"} ({chargement.fait}/{chargement.total})… L'API de l'INSEE est limitée à 30 appels
              par minute : comptez une quinzaine de minutes pour la France entière, à faire une fois. Gardez la page ouverte.
              {chargement.erreurs.length > 0 && (
                <span className="text-avisdoc-coral">
                  {" "}
                  {chargement.erreurs.length} en erreur ({chargement.erreurs.map((e) => e.code).join(", ")}) : {chargement.erreurs[chargement.erreurs.length - 1].message}
                </span>
              )}
            </div>
          ) : (
            <>
              <p>
                {erreur || (communes ? "Le profil des communes n'est pas encore chargé." : "Lecture du profil des communes…")} La carte par commune a besoin du
                recensement (INSEE), des revenus (Filosofi) et des contours des communes : un calcul global, une fois (une quinzaine de minutes).
              </p>
              {communes && (
                <button type="button" onClick={() => charger(false)} className={cn(boutonCls, "mt-3")}>
                  <RefreshCw className="size-4" /> Charger les communes
                </button>
              )}
            </>
          )}
        </div>
      </Card>
    );
  }

  const v = extrapolation?.validation;
  const depsCharges = new Set(communes.map((c) => c.dep)).size;
  return (
    <>
      <Card className="mb-6 overflow-hidden">
        {enTete}
        {extrapolation ? (
          <CarteCommunes communes={communes} couleur={couleur} infobulle={infobulle} points={lieux} departements={departements} />
        ) : (
          <p className="p-5 text-sm text-muted-foreground">Aucun avis rattaché à une commune sur cette période.</p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-5 py-3 text-[12px] text-muted-foreground">
          {v && (
            <span>
              Modèle appris sur {nombre(v.communes)} commune{v.communes > 1 ? "s" : ""} dépistée{v.communes > 1 ? "s" : ""} ({v.departements} département
              {v.departements > 1 ? "s" : ""}).{" "}
              {v.devianceExpliquee === null ? (
                "Trop peu de départements pour le valider : la carte reste proche de la moyenne."
              ) : (
                <>
                  Validation croisée par département : il explique{" "}
                  <strong className={cn("text-avisdoc-ink", v.devianceExpliquee < 0.05 && "text-avisdoc-coral")}>{Math.max(0, Math.round(v.devianceExpliquee * 100))} %</strong> des
                  écarts entre communes{v.devianceExpliquee < 0.05 && " — peu fiable : lire surtout l'accès au dermatologue et la population"}.
                </>
              )}
            </span>
          )}
          {erreur && <span className="text-avisdoc-coral">{erreur}</span>}
          {depsCharges < NB_DEPARTEMENTS && (
            <button type="button" onClick={() => charger(false)} className="font-semibold text-avisdoc-coral underline-offset-2 hover:underline">
              {depsCharges}/{NB_DEPARTEMENTS} départements chargés : charger les manquants
            </button>
          )}
          <button type="button" onClick={() => charger(true)} className="ml-auto underline-offset-2 hover:underline" title="Relit le profil INSEE de toutes les communes (une quinzaine de minutes)">
            Recharger toutes les communes
          </button>
        </div>
      </Card>

      {extrapolation && (
        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          <Card className="overflow-x-auto">
            <div className="border-b border-border px-5 py-3">
              <SectionLabel>Communes prioritaires · charge la plus forte</SectionLabel>
            </div>
            <table className="w-full min-w-[440px] text-left text-[13px]">
              <thead>
                <tr className="text-[11.5px] text-muted-foreground">
                  <th className="px-5 py-2.5 font-semibold">Commune</th>
                  <th className="px-3 py-2.5 text-right font-semibold">15 ans +</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Risque</th>
                  <th className="px-5 py-2.5 text-right font-semibold">Dermatologue</th>
                </tr>
              </thead>
              <tbody>
                {prioritaires.map(({ c, x }) => (
                  <tr key={c.code} className="border-t border-border">
                    <td className="px-5 py-2 font-semibold text-avisdoc-ink">
                      {c.nom} <span className="font-normal text-muted-foreground">({c.dep})</span>
                    </td>
                    <td className="px-3 py-2 text-right">{nombre(Math.round(c.pop15 ?? 0))}</td>
                    <td className="px-3 py-2 text-right">×{fmt(x.risque)}</td>
                    <td className="px-5 py-2 text-right">{km(x.distanceKm)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card className="overflow-x-auto">
            <div className="border-b border-border px-5 py-3">
              <SectionLabel>Ce qui fait varier le risque</SectionLabel>
              <p className="mt-1 text-[12.5px] text-muted-foreground">
                Rapport de risque quand la caractéristique augmente d'un écart-type (×1,00 : sans effet). Profil de la commune du lieu de journée : une
                approximation tant que le domicile des patients n'est pas connu.
              </p>
            </div>
            <table className="w-full min-w-[380px] text-left text-[13px]">
              <tbody>
                {[...extrapolation.effets].sort((a, b) => Math.abs(Math.log(b.rapport)) - Math.abs(Math.log(a.rapport))).map((e) => (
                  <tr key={e.cle} className="border-t border-border first:border-t-0">
                    <td className="px-5 py-2 text-avisdoc-ink">{e.label}</td>
                    <td className="px-5 py-2 text-right font-semibold text-avisdoc-ink">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2.5 rounded-full" style={{ background: couleurRatio(e.rapport) }} />×{fmt(e.rapport)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </>
  );
}

function TableZones({ zones, titre }: { zones: ResultatZone[]; titre?: string }) {
  return (
    <Card className="mb-6 overflow-x-auto">
      <div className="border-b border-border px-5 py-3">
        <SectionLabel>{titre ?? "Départements"} · du plus au moins exposé</SectionLabel>
      </div>
      <table className="w-full min-w-[820px] text-left text-[13px]">
        <thead>
          <tr className="text-[11.5px] text-muted-foreground">
            <th className="px-5 py-2.5 font-semibold">Département</th>
            <th className="px-3 py-2.5 text-right font-semibold">Avis</th>
            <th className="px-3 py-2.5 text-right font-semibold">Observés</th>
            <th className="px-3 py-2.5 text-right font-semibold">Attendus</th>
            <th className="px-3 py-2.5 text-right font-semibold">Ratio brut</th>
            <th className="px-3 py-2.5 text-right font-semibold">Ratio lissé</th>
            <th className="px-3 py-2.5 font-semibold">Intervalle 90 %</th>
            <th className="px-5 py-2.5 font-semibold" title="Dermatologues différents ; un seul requis : effet du requis et de la zone confondus">Requis</th>
          </tr>
        </thead>
        <tbody>
          {zones.map((z) => {
            const visible = resultatsVisibles(z.avis);
            return (
              <tr key={z.zone} className="border-t border-border">
                <td className="px-5 py-2 font-semibold text-avisdoc-ink">
                  {DEPARTEMENTS[z.zone] ?? z.zone} <span className="font-normal text-muted-foreground">({z.zone})</span>
                </td>
                <td className="px-3 py-2 text-right">{nombre(z.avis)}</td>
                <td className="px-3 py-2 text-right" title={visible ? undefined : MOTIF_MASQUE}>{visible ? nombre(z.observes) : MASQUE}</td>
                <td className="px-3 py-2 text-right">{visible ? fmt(z.attendus) : MASQUE}</td>
                <td className="px-3 py-2 text-right">{visible ? fmt(z.ratio) : MASQUE}</td>
                <td className="px-3 py-2 text-right">
                  {visible ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-avisdoc-ink">
                      <span className="size-2.5 rounded-full" style={{ background: couleurRatio(z.lisse) }} />
                      {fmt(z.lisse)}
                    </span>
                  ) : (
                    MASQUE
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                  {visible ? (
                    <>
                      {fmt(z.bas)} – {fmt(z.haut)}
                      {z.signal && (
                        <span className={cn("ml-2 rounded-full px-2 py-0.5 text-[11px] font-semibold", z.signal === "haut" ? "bg-avisdoc-coral-soft text-avisdoc-ink" : "bg-avisdoc-teal-soft text-avisdoc-ink")}>
                          {z.signal === "haut" ? "au-dessus" : "en dessous"}
                        </span>
                      )}
                    </>
                  ) : (
                    MASQUE
                  )}
                </td>
                <td className={cn("px-5 py-2", z.partRequisPrincipal > 0.8 && "text-avisdoc-coral")} title={z.partRequisPrincipal > 0.8 ? "Un requis rend plus de 80 % des avis : la normalisation est fragile" : undefined}>
                  {z.requisDistincts}
                  {z.partRequisPrincipal > 0.8 && " ⚠"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

/** Validation externe : le risque estimé face à l'incidence du mélanome mesurée par les registres des cancers. */
function ValidationExterne({ zones, communes, extrapolation }: { zones: ResultatZone[]; communes: Commune[] | null; extrapolation: Extrapolation | null }) {
  const v = useMemo(() => {
    // Risque moyen du modèle par département, pondéré par les 15 ans ou plus.
    const somme = new Map<string, { r: number; p: number }>();
    if (extrapolation && communes) {
      for (const c of communes) {
        const x = extrapolation.predictions.get(c.code);
        if (!x || !c.pop15) continue;
        const s = somme.get(c.dep) ?? { r: 0, p: 0 };
        s.r += x.risque * c.pop15;
        s.p += c.pop15;
        somme.set(c.dep, s);
      }
    }
    const risqueDep = new Map([...somme].filter(([, s]) => s.p > 0).map(([d, s]) => [d, s.r / s.p]));
    const parDep = new Map(zones.filter((z) => resultatsVisibles(z.avis)).map((z) => [z.zone, { lisse: z.lisse, avis: z.avis }]));
    return valider(risqueDep, parDep);
  }, [zones, communes, extrapolation]);

  const modele = accords(v.lignes, (l) => l.modele);
  const avis = accords(v.lignes, (l) => l.avis?.lisse ?? null);
  const registre = accords(v.lignes, (l) => l.standardise);
  const ecart = (a: { min: number; max: number }) => `×${fmt(a.min)} à ×${fmt(a.max)}`;

  const verdict = (a: { accords: number; n: number }) => {
    if (a.n < 4) return { texte: "trop peu de départements pour juger", ton: "neutre" as const };
    const part = a.accords / a.n;
    if (part >= 0.75) return { texte: "plutôt d'accord avec les registres", ton: "bon" as const };
    if (part > 0.4) return { texte: "ni plus ni moins que le hasard", ton: "neutre" as const };
    return { texte: "plutôt à l'inverse des registres", ton: "mauvais" as const };
  };
  const vm = verdict(modele);
  const va = verdict(avis);
  const tonCls = { bon: "bg-avisdoc-teal-soft", neutre: "bg-muted", mauvais: "bg-avisdoc-coral-soft" };

  return (
    <Card className="mb-6 overflow-x-auto">
      <div className="border-b border-border px-5 py-3">
        <SectionLabel>Validation externe · le modèle face aux registres des cancers</SectionLabel>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          La question : <strong className="text-avisdoc-ink">les départements où les registres comptent plus de mélanomes sont-ils aussi ceux où
          AvisDoc voit plus de risque ?</strong> Référence : registres Francim 2018-2022, {REGISTRES_MELANOME.length} départements, à âge égal (INCa,
          data.gouv.fr).
        </p>
      </div>

      <div className="grid gap-3 px-5 py-4 sm:grid-cols-2">
        {[
          { titre: "Modèle par commune", a: modele, v: vm },
          { titre: "Avis par département", a: avis, v: va },
        ].map(({ titre, a, v: x }) => (
          <div key={titre} className={cn("rounded-lg p-3 text-[13px]", tonCls[x.ton])}>
            <div className="text-[11.5px] font-semibold text-muted-foreground">{titre}</div>
            <div className="mt-1 text-[15px] font-semibold text-avisdoc-ink">
              {a.n ? `D'accord sur ${a.accords} département${a.accords > 1 ? "s" : ""} sur ${a.n}` : "Pas encore de donnée"}
            </div>
            <div className="mt-0.5 text-muted-foreground">
              {x.texte}
              {a.n >= 4 && ` (le hasard en donnerait environ ${Math.round(a.n / 2)})`}
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-1 px-5 pb-3 text-[12.5px] text-muted-foreground">
        {modele.n > 0 && (
          <p>
            Le modèle va de {ecart(modele)} d'un département à l'autre, les registres de {ecart(registre)}
            {modele.max - modele.min < (registre.max - registre.min) / 2 && " : avec peu d'avis, le modèle reste prudent et ramène tout vers la moyenne"}.
          </p>
        )}
        <p>
          À lire avec prudence : un avis positif est une lésion à faire voir, pas un mélanome confirmé ; les journées ne voient qu'une petite partie de
          chaque département ; les registres ne couvrent pas le Sud-Est.
        </p>
      </div>

      <table className="w-full min-w-[600px] text-left text-[13px]">
        <thead>
          <tr className="text-[11.5px] text-muted-foreground">
            <th className="px-5 py-2.5 font-semibold">Département</th>
            <th className="px-3 py-2.5 font-semibold" title="Incidence du mélanome à âge égal, par rapport à la moyenne des départements à registre">Registres</th>
            <th className="px-3 py-2.5 font-semibold" title="Risque moyen des communes du département prédit par le modèle">Modèle AvisDoc</th>
            <th className="px-3 py-2.5 font-semibold" title="Ratio lissé des avis positifs du département">Avis AvisDoc</th>
            <th className="px-5 py-2.5 text-center font-semibold" title="Le modèle place-t-il le département du même côté de la moyenne que les registres ?">Accord</th>
          </tr>
        </thead>
        <tbody>
          {[...v.lignes].sort((a, b) => b.standardise - a.standardise).map((l) => {
            const accord = l.modele == null ? null : l.modele >= 1 === l.standardise >= 1;
            return (
              <tr key={l.registre.dep} className="border-t border-border">
                <td className="px-5 py-2 font-semibold text-avisdoc-ink">
                  {l.registre.nom} <span className="font-normal text-muted-foreground">({l.registre.dep})</span>
                </td>
                <td className="px-3 py-2" title={`${fmt(tauxStandardise(l.registre))} cas / 100 000 à âge égal, ${fmt(tauxBrut(l.registre))} brut (${l.registre.periode})`}>
                  <Cote x={l.standardise} />
                </td>
                <td className="px-3 py-2">{l.modele == null ? "—" : <Cote x={l.modele} />}</td>
                <td className="px-3 py-2" title={l.avis ? `${nombre(l.avis.nb)} avis` : "pas assez d'avis dans ce département"}>{l.avis ? <Cote x={l.avis.lisse} /> : "—"}</td>
                <td className={cn("px-5 py-2 text-center font-semibold", accord ? "text-avisdoc-teal" : "text-avisdoc-coral")}>{accord == null ? "" : accord ? "✓" : "✗"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

/** « plus élevé » / « plus bas » que la moyenne, avec le rapport en petit. */
function Cote({ x }: { x: number }) {
  const haut = x >= 1;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("rounded-full px-2 py-0.5 text-[11.5px] font-semibold text-avisdoc-ink", haut ? "bg-avisdoc-coral-soft" : "bg-avisdoc-teal-soft")}>
        {haut ? "▲ plus élevé" : "▼ plus bas"}
      </span>
      <span className="text-[11.5px] text-muted-foreground">×{fmt(x)}</span>
    </span>
  );
}

/** Ce que le modèle retire selon le public dépisté (×1,00 = moyenne). */
/** Facteurs individuels : rapport des cotes de chaque facteur, toutes choses égales par ailleurs. */
function TableFacteurs({ modele, avis }: { modele: Modele; avis: AvisZone[] }) {
  const lignes = useMemo(() => {
    const n = new Map<string, { n: number; p: number }>();
    for (const a of avis) for (const f of a.facteurs ?? []) {
      const x = n.get(f) ?? { n: 0, p: 0 };
      x.n++;
      if (a.positif) x.p++;
      n.set(f, x);
    }
    // Niveaux « inconnue » et « non renseigné » : dans le modèle, pas dans le tableau.
    return [...modele.facteurs.entries()]
      .filter(([f]) => !/inconnu|non renseigné/.test(f))
      .map(([f, { effet, ecartType }]) => ({
        f,
        cote: Math.exp(effet),
        bas: Math.exp(effet - 1.645 * ecartType),
        haut: Math.exp(effet + 1.645 * ecartType),
        ...(n.get(f) ?? { n: 0, p: 0 }),
      }))
      .sort((a, b) => (a.f.startsWith("Âge") === b.f.startsWith("Âge") ? b.cote - a.cote : a.f.startsWith("Âge") ? -1 : 1));
  }, [modele, avis]);
  return (
    <Card className="mb-6 overflow-x-auto">
      <div className="border-b border-border px-5 py-3">
        <SectionLabel>Profil des patients</SectionLabel>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          Effet propre de chaque facteur sur la probabilité d'un avis positif, à dermatologue, saison et autres facteurs égaux (rapport des cotes, référence :{" "}
          {REFERENCES_RISQUE}). L'attendu de chaque département en tient compte. Un antécédent familial peut faire montrer des lésions par précaution : un
          rapport inférieur à 1 n'y signifie pas un moindre risque.
        </p>
      </div>
      <table className="w-full min-w-[560px] text-left text-[13px]">
        <thead>
          <tr className="text-[11.5px] text-muted-foreground">
            <th className="px-5 py-2.5 font-semibold">Facteur</th>
            <th className="px-3 py-2.5 text-right font-semibold">Avis</th>
            <th className="px-3 py-2.5 text-right font-semibold">Positifs</th>
            <th className="px-3 py-2.5 text-right font-semibold">Effet</th>
            <th className="px-5 py-2.5 font-semibold">Intervalle 90 %</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((l) => {
            const visible = resultatsVisibles(l.n);
            const net = l.bas > 1 || l.haut < 1;
            return (
              <tr key={l.f} className="border-t border-border">
                <td className="px-5 py-2 text-avisdoc-ink">{l.f}</td>
                <td className="px-3 py-2 text-right">{nombre(l.n)}</td>
                <td className="px-3 py-2 text-right">{visible ? `${pct(l.p, l.n)} %` : MASQUE}</td>
                <td className={cn("px-3 py-2 text-right font-semibold", net ? "text-avisdoc-ink" : "text-muted-foreground")}>{visible ? `×${fmt(l.cote)}` : MASQUE}</td>
                <td className="whitespace-nowrap px-5 py-2 text-muted-foreground">
                  {visible ? (
                    <>
                      {fmt(l.bas)} – {fmt(l.haut)}
                      {!net && <span className="ml-2 text-[11px]">non significatif</span>}
                    </>
                  ) : (
                    MASQUE
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

function TableSecteurs({ effets, avis }: { effets: Map<string, number>; avis: AvisZone[] }) {
  const n = new Map<string, number>();
  for (const a of avis) if (a.secteur) n.set(a.secteur, (n.get(a.secteur) ?? 0) + 1);
  const lignes = [...effets.entries()].map(([s, b]) => ({ s: s as Secteur, cote: Math.exp(b), n: n.get(s) ?? 0 })).sort((a, b) => b.cote - a.cote);
  return (
    <Card className="mb-6 overflow-x-auto">
      <div className="border-b border-border px-5 py-3">
        <SectionLabel>Correction par secteur</SectionLabel>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          Le public dépisté pèse sur le taux (travail en extérieur, UV) : un département dont les journées sont surtout du BTP n'est pas « à risque »
          pour cette seule raison. Rapport de cotes, ×1,00 = moyenne.
        </p>
      </div>
      <table className="w-full min-w-[480px] text-left text-[13px]">
        <thead>
          <tr className="text-[11.5px] text-muted-foreground">
            <th className="px-5 py-2.5 font-semibold">Secteur</th>
            <th className="px-3 py-2.5 font-semibold">Exposition</th>
            <th className="px-3 py-2.5 text-right font-semibold">Avis</th>
            <th className="px-5 py-2.5 text-right font-semibold">Effet</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((l) => (
            <tr key={l.s} className="border-t border-border">
              <td className="px-5 py-2 text-avisdoc-ink">{SECTEURS[l.s]?.label ?? l.s}</td>
              <td className="px-3 py-2 text-muted-foreground">{SECTEURS[l.s]?.exterieur === true ? "extérieur" : SECTEURS[l.s]?.exterieur === false ? "intérieur" : "inconnue"}</td>
              <td className="px-3 py-2 text-right">{nombre(l.n)}</td>
              <td className="px-5 py-2 text-right font-semibold text-avisdoc-ink">{resultatsVisibles(l.n) ? `×${fmt(l.cote)}` : MASQUE}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/** Le secteur retenu pour chaque client de l'extraction, et d'où il vient : à vérifier. */
function TableClients({
  clients,
  secteurDe,
  le,
  erreur,
}: {
  clients: string[];
  secteurDe: (c: string) => { secteur: Secteur; direct: boolean; registre: RegistreClient | null; typologie: string | null };
  le: string | null;
  erreur: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <Card className="mt-6 overflow-x-auto">
      <button type="button" onClick={() => setOuvert((o) => !o)} className="flex w-full items-center justify-between px-5 py-3 text-left">
        <SectionLabel>Secteur des clients · {clients.length}</SectionLabel>
        <span className="text-[12px] text-muted-foreground">
          {erreur ? "registre indisponible" : le ? `registre lu le ${new Date(le).toLocaleDateString("fr-FR")}` : "registre non lu"} · {ouvert ? "masquer" : "voir"}
        </span>
      </button>
      {ouvert && (
        <table className="w-full min-w-[720px] border-t border-border text-left text-[13px]">
          <thead>
            <tr className="text-[11.5px] text-muted-foreground">
              <th className="px-5 py-2.5 font-semibold">Client (extraction)</th>
              <th className="px-3 py-2.5 font-semibold">Typologie</th>
              <th className="px-3 py-2.5 font-semibold">Client Qonto · SIREN · NAF</th>
              <th className="px-5 py-2.5 font-semibold">Secteur retenu</th>
            </tr>
          </thead>
          <tbody>
            {clients.sort((a, b) => a.localeCompare(b, "fr")).map((c) => {
              const x = secteurDe(c);
              return (
                <tr key={c} className="border-t border-border">
                  <td className="px-5 py-2 font-semibold text-avisdoc-ink">{c}</td>
                  <td className="px-3 py-2 text-muted-foreground">{x.typologie ?? "—"}</td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {x.registre ? `${x.registre.name} · ${x.registre.siren ?? "sans SIREN"} · ${x.registre.naf ?? "NAF inconnu"}` : "non rapproché"}
                    {!x.direct && x.registre && " (partenaire : non utilisé)"}
                  </td>
                  <td className="px-5 py-2 text-avisdoc-ink">{SECTEURS[x.secteur].label}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

/** Sévérité relative de chaque dermatologue : ce que le modèle retire (×1,00 = moyenne). */
function TableRequis({ effets, avis }: { effets: Map<string, number>; avis: AvisZone[] }) {
  const n = new Map<string, number>();
  for (const a of avis) n.set(a.requis, (n.get(a.requis) ?? 0) + 1);
  const lignes = [...effets.entries()].map(([r, b]) => ({ r, cote: Math.exp(b), n: n.get(r) ?? 0 })).sort((a, b) => b.cote - a.cote);
  return (
    <Card className="overflow-x-auto">
      <div className="border-b border-border px-5 py-3">
        <SectionLabel>Correction par dermatologue</SectionLabel>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          Sévérité relative estimée (rapport de cotes, ×1,00 = moyenne) : un requis à ×1,40 recommande plus souvent, à patients comparables. Ramenée
          vers la moyenne quand il a peu d'avis.
        </p>
      </div>
      <table className="w-full min-w-[480px] text-left text-[13px]">
        <thead>
          <tr className="text-[11.5px] text-muted-foreground">
            <th className="px-5 py-2.5 font-semibold">Requis</th>
            <th className="px-3 py-2.5 text-right font-semibold">Avis</th>
            <th className="px-5 py-2.5 text-right font-semibold">Sévérité relative</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((l) => (
            <tr key={l.r} className="border-t border-border">
              <td className="px-5 py-2 text-avisdoc-ink"><NomPro nom={l.r} /></td>
              <td className="px-3 py-2 text-right">{nombre(l.n)}</td>
              <td className="px-5 py-2 text-right font-semibold text-avisdoc-ink">{resultatsVisibles(l.n) ? `×${fmt(l.cote)}` : MASQUE}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
