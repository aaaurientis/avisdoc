// Statistiques › Zones à risque — taux de détection normalisé par département (étape 1 de
// docs/heatmap-risque.md). Les avis rendus en journée sont rattachés au lieu de leur journée
// (localisé par l'API Adresse, cache partagé avec la carte) ; un modèle retire l'effet du
// dermatologue et de la saison ; chaque département reçoit un ratio observé / attendu lissé.
// Les avis hors journée n'ont pas de lieu : ils ne comptent pas ici.

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Card, SectionLabel } from "../../components/ui";
import { useExpertisesStats, useJournees, useRegles } from "../../data/journeesStore";
import { registreClients, registreEnCache, type RegistreClient } from "../../data/typologiesRepo";
import { estClientDirect, secteurDuClient, SECTEURS, type Secteur } from "../../lib/secteurs";
import { fetchMapsKey, loadGoogleMaps } from "../../lib/googleMaps";
import { cleJournee, issueDe, MASQUE, MOTIF_MASQUE, resultatsVisibles } from "../../lib/expertises";
import { affichageStats } from "../../lib/masquage";
import { aujourdhuiISO, type JourneeDepistage } from "../../lib/journees";
import { analyserZones, DEPARTEMENTS, type AvisZone, type Indicateur, type ResultatZone } from "../../lib/risque";
import { cn } from "@/lib/utils";
import NomPro from "../../components/NomPro";
import { boutonCls, CadreJournees, nombre, pct } from "./commun";
import { clePoint, useLieux } from "./lieux";

const INDICATEURS: { cle: Indicateur; label: string; aide: string }[] = [
  { cle: "exerese", label: "Exérèse", aide: "avis qui recommandent une exérèse" },
  { cle: "orientation", label: "Exérèse + consultation", aide: "avis qui orientent vers un dermatologue (exérèse ou consultation)" },
];

type Periode = "tout" | "24m" | "12m";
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
  const { index, statut } = useExpertisesStats();
  const [indicateur, setIndicateur] = useState<Indicateur>("orientation");
  const [periode, setPeriode] = useState<Periode>("tout");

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
    const positions = new Map<string, { lat: number; lng: number }[]>();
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
          positif: indicateur === "exerese" ? issue === "exerese" : issue !== "non-indispensable",
        });
        positions.set(c.dep, [...(positions.get(c.dep) ?? []), { lat: c.lat, lng: c.lng }]);
      }
    }
    return { avis, positions, horsZone, nonRenseignes };
  }, [journees, coords, index, indicateur, secteurDe]);

  const analyse = useMemo(() => (donnees.avis.length ? analyserZones(donnees.avis) : null), [donnees.avis]);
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

  const positifs = donnees.avis.filter((a) => a.positif).length;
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
        <button type="button" onClick={() => recalculer(true)} disabled={calcul === "en-cours"} className={cn(boutonCls, "ml-auto")}
          title="Relit le secteur des clients dans l'annuaire des entreprises (SIREN Qonto) et relance le calcul">
          {calcul === "en-cours" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Recalculer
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
          saisons égaux. <strong className="text-avisdoc-ink">1,30</strong> = 30 % d'avis positifs de plus qu'attendu. Le ratio lissé ramène les
          départements à peu d'avis vers la moyenne ; l'intervalle est à 90 %.
        </p>
        <p className="mt-2">
          {nombre(donnees.avis.length)} avis en journée retenus ({nombre(positifs)} positifs, {pct(positifs, donnees.avis.length)} %) ·{" "}
          {nombre(donnees.nonRenseignes)} sans recommandation · {nombre(donnees.horsZone)} au lieu non localisé · hors journée : non comptés.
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
          <CarteZones zones={analyse.zones} positions={donnees.positions} />
          <TableZones zones={analyse.zones} />
          <TableSecteurs effets={analyse.modele.secteurs} avis={donnees.avis} />
          <TableRequis effets={analyse.modele.requis} avis={donnees.avis} />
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

/** Un cercle par département, au centre de ses lieux : taille = nombre d'avis, couleur = ratio lissé. */
function CarteZones({ zones, positions }: { zones: ResultatZone[]; positions: Map<string, { lat: number; lng: number }[]> }) {
  const divRef = useRef<HTMLDivElement>(null);
  const carteRef = useRef<any>(null);
  const formesRef = useRef<any[]>([]);
  const infoRef = useRef<any>(null);
  const [etat, setEtat] = useState<"chargement" | "prete" | "sans-cle" | "erreur">("chargement");

  useEffect(() => {
    let annule = false;
    fetchMapsKey()
      .then((cle) => loadGoogleMaps(cle))
      .then((google) => {
        if (annule || !divRef.current) return;
        carteRef.current = new google.maps.Map(divRef.current, { center: { lat: 46.6, lng: 2.45 }, zoom: 6, mapTypeControl: false, streetViewControl: false });
        infoRef.current = new google.maps.InfoWindow();
        setEtat("prete");
      })
      .catch((e) => !annule && setEtat(e?.message === "missing-key" ? "sans-cle" : "erreur"));
    return () => {
      annule = true;
    };
  }, []);

  useEffect(() => {
    if (etat !== "prete") return;
    const google = (window as any).google;
    formesRef.current.forEach((f) => f.setMap(null));
    formesRef.current = [];
    const max = Math.max(1, ...zones.map((z) => z.avis));
    for (const z of zones) {
      const pts = positions.get(z.zone);
      if (!pts?.length) continue;
      const centre = { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length };
      const visible = resultatsVisibles(z.avis);
      const cercle = new google.maps.Circle({
        map: carteRef.current,
        center: centre,
        radius: 8000 + 32000 * Math.sqrt(z.avis / max),
        fillColor: visible ? couleurRatio(z.lisse) : "#b8b8b8",
        fillOpacity: 0.75,
        strokeColor: z.signal === "haut" ? "#8a1c0c" : z.signal === "bas" ? "#0a4f86" : "#ffffff",
        strokeWeight: z.signal ? 3 : 1.5,
      });
      cercle.addListener("click", () => {
        const nom = DEPARTEMENTS[z.zone] ?? z.zone;
        infoRef.current.setContent(
          `<div style="font:13px system-ui"><strong>${nom} (${z.zone})</strong><br>${z.avis} avis · ` +
            (visible ? `ratio lissé ${fmt(z.lisse)} [${fmt(z.bas)} – ${fmt(z.haut)}]` : MOTIF_MASQUE) +
            `</div>`,
        );
        infoRef.current.setPosition(centre);
        infoRef.current.open(carteRef.current);
      });
      formesRef.current.push(cercle);
    }
  }, [etat, zones, positions]);

  return (
    <Card className="mb-6 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
        <SectionLabel>Carte · ratio lissé par département</SectionLabel>
        <span className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
          ×0,5
          <span className="h-2.5 w-28 rounded-full" style={{ background: `linear-gradient(to right, ${couleurRatio(0.5)}, ${couleurRatio(1)}, ${couleurRatio(2)})` }} />
          ×2 · contour épais : écart significatif
        </span>
      </div>
      <div ref={divRef} className="h-[480px] w-full bg-muted">
        {etat === "sans-cle" && <p className="p-5 text-sm text-muted-foreground">Clé Google Maps absente.</p>}
        {etat === "erreur" && <p className="p-5 text-sm text-muted-foreground">La carte n'a pas pu se charger.</p>}
      </div>
    </Card>
  );
}

function TableZones({ zones }: { zones: ResultatZone[] }) {
  return (
    <Card className="mb-6 overflow-x-auto">
      <div className="border-b border-border px-5 py-3">
        <SectionLabel>Départements · du plus au moins exposé</SectionLabel>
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

/** Ce que le modèle retire selon le public dépisté (×1,00 = moyenne). */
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
