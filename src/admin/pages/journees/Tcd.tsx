// Statistiques › Tableau croisé : TCD sur les expertises (données du CSV des expertises, avec le
// nombre de photos de chaque dossier).
//
// Comme un TCD de tableur :
// - glisser-déposer (@dnd-kit) des champs entre « Champs disponibles », « Lignes », « Colonnes » et
//   « Filtres », plusieurs à la fois, réordonnables ;
// - filtres à sélection multiple (avec recherche), plusieurs valeurs à la fois ;
// - tableau (@tanstack/react-table) : lignes imbriquées repliables avec sous-totaux, en-têtes de
//   colonnes sur plusieurs niveaux, tri au clic sur un en-tête, carte de chaleur, export CSV.
// La configuration est retenue dans ce navigateur.
// Règle de l'AIPD : dès qu'un résultat dermatologique est croisé ou filtré, une case de 10 dossiers ou moins est masquée.

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove, horizontalListSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ExpandedState,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Download, Filter, GripVertical, Loader2, RefreshCw, RotateCcw, Search, X } from "lucide-react";
import { Card, PageHeader } from "../../components/ui";
import { chargerExpertises, useExpertisesStats, useJournees } from "../../data/journeesStore";
import { cleJournee, MOTIF_MASQUE } from "../../lib/expertises";
import { dansLaPlage, type ChoixPeriode, type Plage } from "../../lib/journees";
import { LignePeriode, PastillesPeriode, PERIODES, SANS_BORNE, usePeriode } from "./periode";
import { affichageStats } from "../../lib/masquage";
import {
  cleCase,
  cleChemin,
  croiser,
  DIMENSIONS,
  GROUPES,
  IDENTIFIANTS,
  MESURES,
  MESURES_BASE,
  modalites,
  texteCase,
  TOTAL,
  versCsv,
  type Case,
  type Config,
  type Contexte,
  type Croisement,
  type Dimension,
  type Mesure,
} from "../../lib/tcd";
import NomPro, { nomPro } from "../../components/NomPro";
import { cn } from "@/lib/utils";
import { boutonCls, jour, nombre } from "./commun";

type Zone = "champs" | "lignes" | "colonnes" | "filtres";
const PREFIXE_FILTRE = "filtre:";
const idZone = (z: Zone) => `zone:${z}`;

const CONFIG_DEFAUT: Config = { lignes: ["mois"], colonnes: ["photos"], mesures: ["dossiers"], filtres: {}, tri: "naturel", sousTotaux: true };
const STOCKAGE = "avisdoc.tcd-expertises";

interface Reglages {
  config: Config;
  filtresActifs: string[];
  periode: ChoixPeriode;
  /** Bornes de « Dates… ». */
  dates: Plage;
  chaleur: boolean;
}

function reglagesInitiaux(): Reglages {
  const defaut: Reglages = { config: CONFIG_DEFAUT, filtresActifs: [], periode: "12m", dates: SANS_BORNE, chaleur: true };
  try {
    const brut = JSON.parse(localStorage.getItem(STOCKAGE) ?? "null");
    if (!brut?.config) return defaut;
    const connu = (k: unknown): k is string => typeof k === "string" && DIMENSIONS.some((d) => d.cle === k);
    const c = brut.config;
    const mesures = (c.mesures ?? []).filter((m: unknown) => MESURES.some((x) => x.cle === m));
    return {
      config: {
        lignes: (c.lignes ?? []).filter(connu),
        colonnes: (c.colonnes ?? []).filter(connu),
        mesures: mesures.length ? mesures : ["dossiers"],
        filtres: Object.fromEntries(Object.entries(c.filtres ?? {}).filter(([k, v]) => connu(k) && Array.isArray(v))) as Record<string, string[]>,
        tri: "naturel",
        sousTotaux: c.sousTotaux !== false,
      },
      filtresActifs: (brut.filtresActifs ?? []).filter(connu),
      periode: PERIODES.some((p) => p.cle === brut.periode && p.cle !== "avenir") ? brut.periode : "12m",
      dates: {
        debut: typeof brut.dates?.debut === "string" ? brut.dates.debut : null,
        fin: typeof brut.dates?.fin === "string" ? brut.dates.fin : null,
      },
      chaleur: brut.chaleur !== false,
    };
  } catch {
    return defaut;
  }
}

const libelleMois = (k: string) => (/^\d{4}-\d{2}$/.test(k) ? new Date(`${k}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "short", year: "numeric" }) : k);
const dimension = (cle: string) => DIMENSIONS.find((d) => d.cle === cle) as Dimension;
/** Libellé texte d'une modalité (CSV, recherche). */
const libelleJour = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(k) ? new Date(`${k}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" }) : k);
const libelleSemaine = (k: string) => (/^\d{4}-S\d{2}$/.test(k) ? `Semaine ${Number(k.slice(6))} · ${k.slice(0, 4)}` : k);
const libelleIdJournee = (k: string) => (/^\d{4}-\d{2}-\d{2} · /.test(k) ? `${libelleJour(k.slice(0, 10))} · ${k.slice(13)}` : k);
const libelleTexte = (cle: string, v: string) =>
  cle === "mois" || cle === "moisReponse"
    ? libelleMois(v)
    : cle === "jour" || cle === "jourAffectation" || cle === "jourReponse" || cle === "dateJournee"
      ? libelleJour(v)
      : cle === "semaine"
        ? libelleSemaine(v)
        : cle === "idJournee"
          ? libelleIdJournee(v)
          : dimension(cle)?.nom
            ? nomPro(v) || v
            : v;
/** Libellé affiché (noms des professionnels selon les réglages). */
const Libelle = ({ cle, v }: { cle: string; v: string }) => (dimension(cle)?.nom ? <NomPro nom={v} vide="Nom masqué" /> : <>{libelleTexte(cle, v)}</>);

export default function Tcd() {
  const { statut, source, expertises, index } = useExpertisesStats();
  const { extraction } = useJournees();
  const resultats = affichageStats().resultatsDermato;
  const permis = useMemo(() => new Set(DIMENSIONS.filter((d) => resultats || !d.resultat).map((d) => d.cle)), [resultats]);
  const initiaux = useMemo(reglagesInitiaux, []);
  const [config, setConfig] = useState<Config>(initiaux.config);
  const [filtresActifs, setFiltresActifs] = useState<string[]>(initiaux.filtresActifs);
  const { choix: periode, setChoix: setPeriode, dates, setDates, plage } = usePeriode(initiaux.periode, initiaux.dates);
  const [chaleur, setChaleur] = useState(initiaux.chaleur);
  const [filtreOuvert, setFiltreOuvert] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [rechercheChamp, setRechercheChamp] = useState("");

  // Résultats masqués dans les réglages : leurs champs sortent du tableau.
  const cfg: Config = useMemo(
    () => ({
      ...config,
      lignes: config.lignes.filter((k) => permis.has(k)),
      colonnes: config.colonnes.filter((k) => permis.has(k)),
      filtres: Object.fromEntries(Object.entries(config.filtres).filter(([k]) => permis.has(k) && filtresActifs.includes(k))),
    }),
    [config, permis, filtresActifs],
  );
  const filtres = filtresActifs.filter((k) => permis.has(k));
  const disponibles = DIMENSIONS.filter((d) => permis.has(d.cle) && !cfg.lignes.includes(d.cle) && !cfg.colonnes.includes(d.cle)).map((d) => d.cle);
  const termes = sansAccents(rechercheChamp).split(/\s+/).filter(Boolean);
  const champsVisibles = disponibles.filter((k) => {
    const label = sansAccents(DIMENSIONS.find((d) => d.cle === k)?.label ?? k);
    return termes.every((t) => label.includes(t));
  });

  /** Bascule d'une mesure dans « Valeurs » (au moins une reste choisie ; ordre de MESURES conservé). */
  const pastilleMesure = (cle: Mesure, label: string, titre?: string) => {
    const actif = config.mesures.includes(cle);
    return (
      <button
        key={cle}
        type="button"
        title={titre}
        aria-pressed={actif}
        onClick={() =>
          setConfig((c) => {
            const choisies = actif ? c.mesures.filter((k) => k !== cle) : [...c.mesures, cle];
            return choisies.length ? { ...c, mesures: MESURES.map((y) => y.cle).filter((k) => choisies.includes(k)) } : c;
          })
        }
        className={cn(
          "whitespace-nowrap rounded-full border px-2.5 py-1 text-[12.5px] transition-colors",
          actif ? "border-avisdoc-ink bg-avisdoc-ink text-white" : "border-border bg-card text-avisdoc-ink hover:border-avisdoc-ink/40",
        )}
      >
        {actif ? "✓ " : ""}
        {label}
      </button>
    );
  };

  useEffect(() => {
    try {
      localStorage.setItem(STOCKAGE, JSON.stringify({ config, filtresActifs, periode, dates, chaleur }));
    } catch {
      /* stockage indisponible : la configuration n'est simplement pas retenue */
    }
  }, [config, filtresActifs, periode, dates, chaleur]);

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

  const liste = useMemo(() => dansLaPlage(expertises, plage, (e) => e.envoi), [expertises, plage]);
  const x = useMemo(() => croiser(liste, cfg, ctx), [liste, cfg, ctx]);

  // ── Glisser-déposer ──
  const capteurs = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const zoneDe = (id: string): Zone | null => {
    if (id.startsWith("zone:")) return id.slice(5) as Zone;
    if (id.startsWith(PREFIXE_FILTRE)) return "filtres";
    if (cfg.lignes.includes(id)) return "lignes";
    if (cfg.colonnes.includes(id)) return "colonnes";
    if (disponibles.includes(id)) return "champs";
    return null;
  };
  const ajouterFiltre = (cle: string, avant?: string) => {
    setFiltresActifs((f) => {
      const sans = f.filter((k) => k !== cle);
      const i = avant ? sans.indexOf(avant) : -1;
      return i < 0 ? [...sans, cle] : [...sans.slice(0, i), cle, ...sans.slice(i)];
    });
    setFiltreOuvert(cle);
  };
  const retirerFiltre = (cle: string) => setFiltresActifs((f) => f.filter((k) => k !== cle));
  /** Place un champ dans Lignes ou Colonnes (avant `avant`), ou le rend aux champs disponibles. */
  const placer = (cle: string, zone: Zone, avant?: string) =>
    setConfig((c) => {
      const lignes = c.lignes.filter((k) => k !== cle);
      const colonnes = c.colonnes.filter((k) => k !== cle);
      const inserer = (l: string[]) => {
        const i = avant ? l.indexOf(avant) : -1;
        return i < 0 ? [...l, cle] : [...l.slice(0, i), cle, ...l.slice(i)];
      };
      return { ...c, lignes: zone === "lignes" ? inserer(lignes) : lignes, colonnes: zone === "colonnes" ? inserer(colonnes) : colonnes };
    });

  const finGlisser = ({ active, over }: DragEndEvent) => {
    setEnCours(null);
    if (!over) return;
    const id = String(active.id);
    const cible = String(over.id);
    const de = zoneDe(id);
    const vers = zoneDe(cible);
    if (!de || !vers) return;
    const cle = id.startsWith(PREFIXE_FILTRE) ? id.slice(PREFIXE_FILTRE.length) : id;
    const avant = cible.startsWith("zone:") ? undefined : cible.startsWith(PREFIXE_FILTRE) ? cible.slice(PREFIXE_FILTRE.length) : cible;
    if (de === "filtres") {
      if (vers === "filtres") {
        if (avant && avant !== cle) setFiltresActifs((f) => arrayMove(f, f.indexOf(cle), f.indexOf(avant)));
      } else if (vers === "champs") retirerFiltre(cle);
      else placer(cle, vers, avant);
      return;
    }
    // Vers les filtres : le champ y est copié (il peut rester en lignes ou en colonnes).
    if (vers === "filtres") return ajouterFiltre(cle, avant);
    if (de === vers && (de === "lignes" || de === "colonnes")) {
      if (avant && avant !== cle)
        setConfig((c) => ({ ...c, [de]: arrayMove(c[de], c[de].indexOf(cle), c[de].indexOf(avant)) }));
      return;
    }
    placer(cle, vers, vers === "champs" ? undefined : avant);
  };
  const debutGlisser = ({ active }: DragStartEvent) => {
    setFiltreOuvert(null);
    const id = String(active.id);
    setEnCours(id.startsWith(PREFIXE_FILTRE) ? id.slice(PREFIXE_FILTRE.length) : id);
  };

  const exporter = () => {
    const csv = versCsv(x, cfg, libelleTexte);
    const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `AvisDoc - TCD expertises - ${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const puce = (cle: string, zone: Zone) => (
    <PuceTriable
      key={zone === "filtres" ? PREFIXE_FILTRE + cle : cle}
      id={zone === "filtres" ? PREFIXE_FILTRE + cle : cle}
      cle={cle}
      zone={zone}
      choisis={zone === "filtres" ? (cfg.filtres[cle] ?? []) : undefined}
      ouvrir={zone === "filtres" ? () => setFiltreOuvert(filtreOuvert === cle ? null : cle) : undefined}
      retirer={zone === "champs" ? undefined : () => (zone === "filtres" ? retirerFiltre(cle) : placer(cle, "champs"))}
      raccourcis={
        zone === "champs"
          ? [
              { label: "L", titre: "En lignes", faire: () => placer(cle, "lignes") },
              { label: "C", titre: "En colonnes", faire: () => placer(cle, "colonnes") },
              { label: <Filter className="size-3" />, titre: "Filtrer", faire: () => ajouterFiltre(cle) },
            ]
          : undefined
      }
    >
      {zone === "filtres" && filtreOuvert === cle && (
        <MenuFiltre
          dimension={dimension(cle)}
          options={modalites(liste, dimension(cle), ctx)}
          choisis={config.filtres[cle] ?? []}
          changer={(v) => setConfig((c) => ({ ...c, filtres: { ...c.filtres, [cle]: v } }))}
          fermer={() => setFiltreOuvert(null)}
        />
      )}
    </PuceTriable>
  );

  return (
    <div>
      <PageHeader
        title="Tableau croisé"
        subtitle={source ? `Expertises — extraction du ${jour(source.date)} (${source.nom}), avec le nombre de photos par dossier` : "Expertises"}
        action={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={exporter} disabled={statut !== "pret" || !x.dossiers} className={boutonCls}>
              <Download className="size-4" /> Exporter le tableau
            </button>
            <button type="button" onClick={() => void chargerExpertises()} disabled={statut !== "pret"} className={boutonCls}>
              {statut !== "pret" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Actualiser
            </button>
          </div>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <PastillesPeriode choix={periode} changer={setPeriode} sansAvenir />
      </div>
      <LignePeriode choix={periode} dates={dates} changerDates={setDates} plage={plage} note="date d'envoi de l'avis" />

      <DndContext sensors={capteurs} collisionDetection={closestCenter} onDragStart={debutGlisser} onDragEnd={finGlisser} onDragCancel={() => setEnCours(null)}>
        <div className="space-y-3">
          <ZoneDepot
            zone="champs"
            titre="Champs disponibles"
            aide={disponibles.length ? "Aucun champ ne correspond à la recherche." : "Tous les champs sont placés."}
            ids={champsVisibles}
            large
            entete={
              <label className="flex w-full max-w-64 items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1 text-[12.5px] focus-within:border-avisdoc-teal">
                <Search className="size-3.5 shrink-0 text-muted-foreground" />
                <input
                  type="search"
                  value={rechercheChamp}
                  onChange={(e) => setRechercheChamp(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && setRechercheChamp("")}
                  placeholder="Rechercher un champ"
                  aria-label="Rechercher un champ"
                  className="w-full bg-transparent outline-none placeholder:text-muted-foreground/80"
                />
              </label>
            }
          >
            {GROUPES.map((g) => {
              const ks = champsVisibles.filter((k) => dimension(k).groupe === g);
              return ks.length ? (
                <div key={g} className="flex w-full flex-wrap items-center gap-1.5 border-t border-border/60 pt-1.5 first:border-t-0 first:pt-0">
                  <span className="w-24 shrink-0 text-[11px] font-semibold text-muted-foreground">{g}</span>
                  {ks.map((k) => puce(k, "champs"))}
                </div>
              ) : null;
            })}
          </ZoneDepot>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <ZoneDepot zone="filtres" titre="Filtres" aide="Déposez un champ pour filtrer ses valeurs" ids={filtres.map((k) => PREFIXE_FILTRE + k)}>
              {filtres.map((k) => puce(k, "filtres"))}
            </ZoneDepot>
            <ZoneDepot zone="lignes" titre="Lignes" aide="Déposez un ou plusieurs champs" ids={cfg.lignes}>
              {cfg.lignes.map((k) => puce(k, "lignes"))}
            </ZoneDepot>
            <ZoneDepot zone="colonnes" titre="Colonnes" aide="Déposez un ou plusieurs champs" ids={cfg.colonnes}>
              {cfg.colonnes.map((k) => puce(k, "colonnes"))}
            </ZoneDepot>
            <div className="rounded-xl border-2 border-dashed border-border bg-card/60 p-2.5">
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Valeurs</div>
              <div className="flex flex-wrap gap-1.5">{MESURES_BASE.map((m) => pastilleMesure(m.cle, m.label))}</div>
              <div className="mt-2.5 mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Comptes sur les identifiants</div>
              <div className="grid grid-cols-[auto_auto_auto] items-center justify-start gap-x-1.5 gap-y-1">
                {IDENTIFIANTS.map((i) => (
                  <Fragment key={i.cle}>
                    <span className="pr-1 text-[12.5px] text-avisdoc-ink">{i.label}</span>
                    {pastilleMesure(`nb:${i.cle}`, "Nb valeurs", `${i.label} — nombre de valeurs renseignées`)}
                    {pastilleMesure(`uniques:${i.cle}`, "Uniques", `${i.label} — nombre de valeurs distinctes`)}
                  </Fragment>
                ))}
              </div>
            </div>
          </div>
        </div>
        <DragOverlay>{enCours ? <span className="inline-flex rounded-full border border-avisdoc-ink bg-card px-3 py-1 text-[12.5px] shadow-lg">{dimension(enCours).label}</span> : null}</DragOverlay>
      </DndContext>

      {/* ── Options ── */}
      <div className="my-3 flex flex-wrap items-center gap-2 text-[12.5px]">
        <Bascule actif={config.sousTotaux} changer={(v) => setConfig((c) => ({ ...c, sousTotaux: v }))}>
          Sous-totaux
        </Bascule>
        <Bascule actif={chaleur} changer={setChaleur}>
          Carte de chaleur
        </Bascule>
        <button type="button" onClick={() => setConfig((c) => ({ ...c, lignes: c.colonnes, colonnes: c.lignes }))} className="rounded-full border border-border bg-card px-3 py-1 hover:border-avisdoc-ink/40">
          ⇄ Inverser lignes et colonnes
        </button>
        <button
          type="button"
          onClick={() => {
            setConfig(CONFIG_DEFAUT);
            setFiltresActifs([]);
          }}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1 hover:border-avisdoc-ink/40"
        >
          <RotateCcw className="size-3.5" /> Réinitialiser
        </button>
        <span className="ml-auto text-muted-foreground">
          {nombre(x.dossiers)} dossier{x.dossiers > 1 ? "s" : ""}
          {x.dossiers !== liste.length && ` sur ${nombre(liste.length)} (filtres)`}
        </span>
      </div>

      {statut !== "pret" ? (
        <Card className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Lecture des expertises…
        </Card>
      ) : !x.dossiers ? (
        <Card className="p-6 text-sm text-muted-foreground">Aucune expertise pour cette sélection.</Card>
      ) : (
        <Tableau x={x} cfg={cfg} chaleur={chaleur} />
      )}

      <p className="mt-3 text-[12px] text-muted-foreground">
        Cliquez un en-tête pour trier (le tri s'applique à chaque niveau). Nombre de photos : liens de photos du dossier (colonnes files.N.URL), connus depuis le nouveau
        format de l'extraction (décembre 2026) ; « n.d. » quand aucun dossier de la case ne les a. Patients : distincts dans chaque case.
        {x.masquage && " Un résultat dermatologique est croisé ou filtré : une case de 10 dossiers ou moins est masquée (« — », règle de l'AIPD)."}
      </p>
    </div>
  );
}

/** Une zone de dépôt : champs triables (glisser pour réordonner ou changer de zone). */
/** Minuscules sans accents, pour une recherche tolérante (« departement » trouve « Département »). */
function sansAccents(t: string): string {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function ZoneDepot({
  zone,
  titre,
  aide,
  ids,
  large,
  entete,
  children,
}: {
  zone: Zone;
  titre: string;
  aide: string;
  ids: string[];
  large?: boolean;
  entete?: ReactNode;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: idZone(zone) });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "rounded-xl border-2 border-dashed p-2.5 transition-colors",
        large ? "bg-muted/30" : "min-h-[84px] bg-card/60",
        isOver ? "border-avisdoc-teal bg-avisdoc-teal/5" : "border-border",
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{titre}</div>
        {entete}
      </div>
      <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
        <div className="flex min-h-[30px] flex-wrap gap-1.5">
          {children}
          {!ids.length && <span className="py-1 text-[12px] text-muted-foreground/80">{aide}</span>}
        </div>
      </SortableContext>
    </div>
  );
}

function PuceTriable({
  id,
  cle,
  zone,
  choisis,
  ouvrir,
  retirer,
  raccourcis,
  children,
}: {
  id: string;
  cle: string;
  zone: Zone;
  choisis?: string[];
  ouvrir?: () => void;
  retirer?: () => void;
  raccourcis?: { label: ReactNode; titre: string; faire: () => void }[];
  children?: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const d = dimension(cle);
  const filtre = zone === "filtres";
  return (
    <span
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group relative inline-flex items-center gap-1 rounded-full border py-1 pl-1.5 pr-1 text-[12.5px]",
        isDragging && "opacity-40",
        filtre && choisis?.length ? "border-avisdoc-teal bg-avisdoc-teal/10" : zone === "champs" ? "border-border bg-card" : "border-avisdoc-ink/30 bg-card",
      )}
    >
      <span {...attributes} {...listeners} className="cursor-grab touch-none text-muted-foreground/70 active:cursor-grabbing" aria-label={`Déplacer ${d.label}`}>
        <GripVertical className="size-3.5" />
      </span>
      {filtre ? (
        <button type="button" onClick={ouvrir} className="inline-flex items-center gap-1">
          {d.label}
          {!!choisis?.length && <span className="rounded-full bg-avisdoc-teal px-1.5 text-[10.5px] font-semibold text-white">{choisis.length}</span>}
          <ChevronDown className="size-3.5" />
        </button>
      ) : (
        <span>{d.label}</span>
      )}
      {d.resultat && <span className="rounded bg-avisdoc-coral/15 px-1 text-[10px] text-avisdoc-coral" title="Résultat dermatologique : masquage AIPD">AIPD</span>}
      {raccourcis && (
        <span className="ml-0.5 hidden gap-0.5 group-hover:inline-flex group-focus-within:inline-flex">
          {raccourcis.map((r) => (
            <button key={r.titre} type="button" title={r.titre} onClick={r.faire} className="grid size-5 place-items-center rounded bg-muted text-[10.5px] font-semibold text-avisdoc-ink hover:bg-avisdoc-ink/15">
              {r.label}
            </button>
          ))}
        </span>
      )}
      {retirer && (
        <button type="button" onClick={retirer} title="Retirer" className="grid size-4 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-avisdoc-ink">
          <X className="size-3" />
        </button>
      )}
      {children}
    </span>
  );
}

function Bascule({ actif, changer, children }: { actif: boolean; changer: (v: boolean) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={actif}
      onClick={() => changer(!actif)}
      className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1", actif ? "border-avisdoc-teal/50 bg-avisdoc-teal/10 text-avisdoc-ink" : "border-border bg-card text-muted-foreground")}
    >
      <span className={cn("relative h-3.5 w-6 rounded-full transition-colors", actif ? "bg-avisdoc-teal" : "bg-muted-foreground/30")}>
        <span className={cn("absolute top-0.5 size-2.5 rounded-full bg-white transition-all", actif ? "left-3" : "left-0.5")} />
      </span>
      {children}
    </button>
  );
}

/** Sélection multiple des valeurs d'un champ, avec recherche. */
function MenuFiltre({
  dimension: d,
  options,
  choisis,
  changer,
  fermer,
}: {
  dimension: Dimension;
  options: { valeur: string; dossiers: number }[];
  choisis: string[];
  changer: (v: string[]) => void;
  fermer: () => void;
}) {
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dehors = (e: MouseEvent) => {
      if (ref.current && !ref.current.parentElement?.contains(e.target as Node)) fermer();
    };
    const echap = (e: KeyboardEvent) => e.key === "Escape" && fermer();
    document.addEventListener("mousedown", dehors);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("mousedown", dehors);
      document.removeEventListener("keydown", echap);
    };
  }, [fermer]);
  const visibles = options.filter((o) => !q || libelleTexte(d.cle, o.valeur).toLowerCase().includes(q.toLowerCase()));
  const set = new Set(choisis);
  const basculer = (v: string) => changer(set.has(v) ? choisis.filter((y) => y !== v) : [...choisis, v]);
  return (
    <div
      ref={ref}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className="absolute left-0 top-full z-30 mt-1.5 w-72 cursor-default rounded-xl border border-border bg-card p-2 text-[13px] shadow-xl"
    >
      <label className="mb-2 flex items-center gap-2 rounded-lg border border-border px-2 py-1.5">
        <Search className="size-3.5 text-muted-foreground" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Rechercher (${options.length})`} className="w-full bg-transparent outline-none" />
      </label>
      <div className="mb-1.5 flex gap-3 px-1 text-[12px]">
        <button type="button" className="text-avisdoc-teal hover:underline" onClick={() => changer([...new Set([...choisis, ...visibles.map((o) => o.valeur)])])}>
          Tout cocher{q ? " (résultats)" : ""}
        </button>
        <button type="button" className="text-muted-foreground hover:underline" onClick={() => changer(q ? choisis.filter((v) => !visibles.some((o) => o.valeur === v)) : [])}>
          Effacer
        </button>
        <span className="ml-auto text-muted-foreground">{choisis.length ? `${choisis.length} choisi${choisis.length > 1 ? "s" : ""}` : "Tout"}</span>
      </div>
      <ul className="max-h-64 overflow-y-auto">
        {visibles.slice(0, MAX_VALEURS_MENU).map((o) => (
          <li key={o.valeur}>
            <label className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 hover:bg-muted/60">
              <input type="checkbox" checked={set.has(o.valeur)} onChange={() => basculer(o.valeur)} className="accent-avisdoc-teal" />
              <span className="min-w-0 flex-1 truncate">
                <Libelle cle={d.cle} v={o.valeur} />
              </span>
              <span className="text-[11.5px] tabular-nums text-muted-foreground">{nombre(o.dossiers)}</span>
            </label>
          </li>
        ))}
        {!visibles.length && <li className="px-1.5 py-2 text-muted-foreground">Aucune valeur.</li>}
        {visibles.length > MAX_VALEURS_MENU && (
          <li className="px-1.5 py-2 text-[12px] text-muted-foreground">
            {nombre(visibles.length - MAX_VALEURS_MENU)} autres valeurs : affinez la recherche (« Tout cocher » les prend toutes).
          </li>
        )}
      </ul>
    </div>
  );
}

// ── Tableau (TanStack Table) ─────────────────────────────────────────────────

/** Une ligne du tableau : un niveau des lignes (sous-total) avec ses enfants, ou une feuille. */
interface Rang {
  id: string;
  chemin: string[];
  niveau: number;
  sousTotal: boolean;
  /** Ordre naturel (dates, tranches, effectifs) : valeur de tri de la colonne des libellés. */
  ordre: number;
  subRows?: Rang[];
}

/** L'arbre des lignes : chaque sous-total porte ses enfants ; sans sous-totaux, des feuilles à plat. */
function arbre(x: Croisement): Rang[] {
  const racine: Rang[] = [];
  const parCle = new Map<string, Rang>();
  x.lignes.forEach((l, ordre) => {
    const r: Rang = { id: l.cle, chemin: l.chemin, niveau: l.niveau, sousTotal: l.sousTotal, ordre };
    parCle.set(l.cle, r);
    const parent = l.chemin.length > 1 ? parCle.get(cleChemin(l.chemin.slice(0, -1))) : undefined;
    if (parent) (parent.subRows ??= []).push(r);
    else racine.push(r);
  });
  return racine;
}

/** Valeurs listées dans un menu de filtre (un identifiant peut en avoir des milliers). */
const MAX_VALEURS_MENU = 300;

const aide = createColumnHelper<Rang>();

function Tableau({ x, cfg, chaleur }: { x: Croisement; cfg: Config; chaleur: boolean }) {
  const mesures = useMemo<Mesure[]>(() => (cfg.mesures.length ? cfg.mesures : ["dossiers"]), [cfg.mesures]);
  const avecColonnes = cfg.colonnes.length > 0;
  const donnees = useMemo(() => arbre(x), [x]);
  const [tri, setTri] = useState<SortingState>([]);
  const [deplies, setDeplies] = useState<ExpandedState>(true);
  useEffect(() => setDeplies(true), [cfg.lignes.join(), cfg.sousTotaux]); // eslint-disable-line react-hooks/exhaustive-deps

  // Carte de chaleur : intensité par mesure, sur les cases des feuilles hors totaux.
  const maxi = useMemo(() => {
    const m = new Map<Mesure, number>();
    for (const l of x.lignes) {
      if (l.sousTotal) continue;
      for (const c of avecColonnes ? x.colonnes : [[]]) {
        const k = x.cases.get(cleCase(l.cle, avecColonnes ? cleChemin(c) : TOTAL));
        for (const me of mesures) {
          const v = k?.valeurs[me];
          if (typeof v === "number") m.set(me, Math.max(m.get(me) ?? 0, v));
        }
      }
    }
    return m;
  }, [x, mesures, avecColonnes]);

  const colonnes = useMemo(() => {
    const lbl = (m: Mesure) => MESURES.find((y) => y.cle === m)!.label;
    const valeur = (cleCol: string, m: Mesure, chauffe: boolean) =>
      aide.accessor(
        (r) => {
          const v = x.cases.get(cleCase(r.id, cleCol))?.valeurs[m];
          return typeof v === "number" ? v : undefined;
        },
        {
          id: `${cleCol}|${m}`,
          header: lbl(m),
          sortUndefined: "last",
          sortDescFirst: true,
          meta: { droite: true },
          cell: ({ row }) => <CaseValeur c={x.cases.get(cleCase(row.original.id, cleCol))} m={m} max={chaleur && chauffe && !row.original.sousTotal ? maxi.get(m) : undefined} fort={row.original.sousTotal} />,
        },
      );
    /** Une combinaison de colonnes : ses mesures (ou la mesure seule, sous l'en-tête de la combinaison). */
    const groupe = (cleCol: string, entete: ReactNode, id: string, chauffe: boolean): ColumnDef<Rang, unknown> =>
      mesures.length > 1
        ? aide.group({ id: `g:${id}`, header: () => entete, columns: mesures.map((m) => valeur(cleCol, m, chauffe)) })
        : ({ ...valeur(cleCol, mesures[0], chauffe), header: () => entete } as ColumnDef<Rang, unknown>);
    /** En-têtes de colonnes sur plusieurs niveaux : un groupe par préfixe commun. */
    const niveaux = (combis: string[][], niveau: number): ColumnDef<Rang, unknown>[] => {
      const groupes = new Map<string, string[][]>();
      for (const c of combis) groupes.set(c[niveau], [...(groupes.get(c[niveau]) ?? []), c]);
      return [...groupes].map(([v, membres]) => {
        const entete = <Libelle cle={cfg.colonnes[niveau]} v={v} />;
        if (niveau === cfg.colonnes.length - 1) return groupe(cleChemin(membres[0]), entete, cleChemin(membres[0]), true);
        return aide.group({ id: `n${niveau}:${cleChemin(membres[0].slice(0, niveau + 1))}`, header: () => entete, columns: niveaux(membres, niveau + 1) });
      });
    };
    const libelle = aide.accessor((r) => r.ordre, {
      id: "libelle",
      header: () => cfg.lignes.map((k) => dimension(k).label).join(" › ") || "Total",
      sortDescFirst: false,
      cell: ({ row }) => {
        const r = row.original;
        const contenu = cfg.sousTotaux
          ? <Libelle cle={cfg.lignes[r.niveau]} v={r.chemin[r.niveau]} />
          : r.chemin.map((v, i) => (
              <span key={i}>
                {i > 0 && <span className="text-muted-foreground"> › </span>}
                <Libelle cle={cfg.lignes[i]} v={v} />
              </span>
            ));
        return (
          <div className="flex items-center gap-1" style={{ paddingLeft: cfg.sousTotaux ? r.niveau * 18 : 0 }}>
            {row.getCanExpand() ? (
              <button type="button" onClick={row.getToggleExpandedHandler()} className="inline-flex items-center gap-1 font-semibold" aria-expanded={row.getIsExpanded()}>
                {row.getIsExpanded() ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                {contenu}
              </button>
            ) : (
              <span className={cn(cfg.sousTotaux && cfg.lignes.length > 1 && "pl-[18px]")}>{contenu}</span>
            )}
          </div>
        );
      },
    });
    const total = groupe(TOTAL, "Total", "total", !avecColonnes);
    return [libelle, ...(avecColonnes ? niveaux(x.colonnes, 0) : []), ...(avecColonnes ? [aide.group({ id: "g:totaux", header: "Total", columns: [total] })] : [total])] as ColumnDef<Rang, unknown>[];
  }, [x, cfg, mesures, avecColonnes, chaleur, maxi]);

  const table = useReactTable({
    data: donnees,
    columns: colonnes,
    state: { sorting: tri, expanded: deplies },
    onSortingChange: setTri,
    onExpandedChange: setDeplies,
    getSubRows: (r) => r.subRows,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    getRowId: (r) => r.id,
  });
  const feuilles = table.getVisibleLeafColumns();

  return (
    <Card className="overflow-hidden p-0">
      {cfg.lignes.length > 1 && cfg.sousTotaux && (
        <div className="flex gap-3 border-b border-border px-3 py-1.5 text-[12px]">
          <button type="button" className="text-avisdoc-teal hover:underline" onClick={() => table.toggleAllRowsExpanded(true)}>
            Tout déplier
          </button>
          <button type="button" className="text-muted-foreground hover:underline" onClick={() => table.toggleAllRowsExpanded(false)}>
            Tout replier
          </button>
        </div>
      )}
      <div className="overflow-auto" style={{ maxHeight: "75vh" }}>
        <table className="w-full border-separate border-spacing-0 text-[13px] tabular-nums">
          <thead className="sticky top-0 z-20">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => {
                  const libelle = h.column.id === "libelle";
                  // Colonne des libellés : une seule case, sur toute la hauteur des en-têtes.
                  if (libelle && hg.depth > 0) return null;
                  const vide = h.isPlaceholder && !libelle;
                  const triable = h.column.getCanSort() && (libelle || !h.subHeaders.length);
                  const sens = h.column.getIsSorted();
                  return (
                    <th
                      key={h.id}
                      colSpan={h.colSpan}
                      rowSpan={libelle ? table.getHeaderGroups().length : undefined}
                      className={cn(
                        "whitespace-nowrap border-b border-l border-white/15 bg-avisdoc-ink px-3 py-2 font-semibold text-white",
                        libelle ? "sticky left-0 z-10 min-w-[220px] border-l-0 text-left align-bottom" : h.subHeaders.length ? "text-center" : "text-right",
                      )}
                    >
                      {vide ? null : triable ? (
                        <button type="button" onClick={h.column.getToggleSortingHandler()} className={cn("inline-flex items-center gap-1", !libelle && "justify-end")} title="Trier">
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {sens === "asc" ? <ArrowUp className="size-3" /> : sens === "desc" ? <ArrowDown className="size-3" /> : null}
                        </button>
                      ) : (
                        flexRender(h.column.columnDef.header, h.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id} className={cn(row.original.sousTotal ? "bg-muted/50" : "bg-card hover:bg-muted/30")}>
                {row.getVisibleCells().map((cell) => (
                  <td
                    key={cell.id}
                    className={cn(
                      "whitespace-nowrap border-b border-border px-3 py-1.5",
                      cell.column.id === "libelle" ? cn("sticky left-0 z-10", row.original.sousTotal ? "bg-muted" : "bg-card") : "text-right",
                    )}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot className="sticky bottom-0 z-20">
            <tr>
              {feuilles.map((col) => {
                if (col.id === "libelle") return <td key={col.id} className="sticky left-0 border-t-2 border-avisdoc-ink bg-card px-3 py-2 font-semibold">Total</td>;
                const [cleCol, m] = col.id.split("|") as [string, Mesure];
                return (
                  <td key={col.id} className="whitespace-nowrap border-t-2 border-avisdoc-ink bg-card px-3 py-2 text-right font-semibold">
                    {texteCase(x.cases.get(cleCase(TOTAL, cleCol)), m)}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  );
}

/** Une case : la valeur, masquée (AIPD) ou vide, teintée selon son intensité. */
function CaseValeur({ c, m, max, fort }: { c: Case | undefined; m: Mesure; max?: number; fort: boolean }) {
  const v = c?.valeurs[m];
  const ratio = max && typeof v === "number" ? v / max : 0;
  return (
    <span
      className={cn("-mx-3 -my-1.5 block px-3 py-1.5", fort && "font-semibold")}
      style={ratio ? { backgroundColor: `hsl(var(--avisdoc-teal) / ${(0.06 + ratio * 0.5).toFixed(2)})` } : undefined}
      title={c?.masquee ? MOTIF_MASQUE : c ? `${nombre(c.dossiers)} dossier${c.dossiers > 1 ? "s" : ""}` : undefined}
    >
      {texteCase(c, m) || " "}
    </span>
  );
}
