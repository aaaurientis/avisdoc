// Gabarit des écrans du Hub, tiré de la refonte de la fiche requérant : en-tête de fiche
// (avatar, état, actions, menu « … »), parcours, bandeau « Prochaine action », deux
// colonnes (principale + latérale), sections en cartes, listes d'informations,
// indicateurs, tableaux bordés et historique repliable.
//
// Chaque écran s'en sert pour qu'on n'ait rien à réapprendre en passant de l'un à l'autre.

import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, MoreHorizontal, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge, Card, SectionLabel } from "./ui";

// ── Boutons ─────────────────────────────────────────────────────────────────────

/** Bouton d'action principal (bleu AvisDoc). */
export const BTN_PRINCIPAL =
  "inline-flex h-9 items-center gap-1.5 rounded-full bg-avisdoc-teal px-4 text-[12.5px] font-bold text-white transition-[filter] hover:brightness-95 disabled:opacity-50";
/** Bouton sombre (action forte dans une carte). */
export const BTN_SOMBRE =
  "inline-flex h-9 items-center gap-1.5 rounded-full bg-avisdoc-ink px-4 text-[12.5px] font-bold text-white transition-[filter] hover:brightness-110 disabled:opacity-50";
/** Bouton secondaire bordé (actions de l'en-tête). */
export const BTN_SECONDAIRE =
  "inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-[12.5px] font-semibold text-avisdoc-ink transition-colors hover:bg-muted disabled:opacity-50";
/** Bouton destructif bordé. */
export const BTN_DANGER =
  "inline-flex h-9 items-center gap-1.5 rounded-full border border-rose-200 bg-card px-3.5 text-[12.5px] font-semibold text-rose-700 transition-colors hover:border-rose-400 disabled:opacity-50";
/** Petit bouton gris dans une ligne (Consulter, Télécharger…). */
export const BTN_LIGNE =
  "inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1.5 text-[11.5px] font-bold text-avisdoc-ink transition-[filter] hover:brightness-95 disabled:opacity-50";
/** Petit bouton pointillé « + Ajouter » dans l'en-tête d'une section. */
export const BTN_AJOUT =
  "inline-flex items-center gap-1 rounded-full border border-dashed border-border px-3 py-1.5 text-[12px] font-semibold text-avisdoc-ink transition-colors hover:bg-muted disabled:opacity-50";
/** Lien d'action discret (Tout voir, Modifier…). */
export const LIEN_ACTION = "text-[12.5px] font-semibold text-avisdoc-teal hover:underline";

/** Champ de saisie standard. */
export const CHAMP =
  "hub-input rounded-lg border border-border bg-card px-3 py-2 text-[13px] outline-none focus:border-avisdoc-teal";

// ── Badges d'état (mêmes teintes partout) ─────────────────────────────────────

export const TEINTE = {
  ok: "bg-emerald-100 text-emerald-700",
  attente: "bg-amber-100 text-amber-800",
  alerte: "bg-orange-100 text-orange-700",
  erreur: "bg-rose-100 text-rose-700",
  info: "bg-indigo-100 text-indigo-700",
  neutre: "bg-slate-100 text-slate-600",
} as const;
export type Teinte = keyof typeof TEINTE;

// ── Navigation et états de page ──────────────────────────────────────────────

/** Lien de retour vers la liste, au-dessus d'une fiche. */
export function LienRetour({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1.5 self-start text-[13px] font-semibold text-muted-foreground transition-colors hover:text-avisdoc-ink">
      <ArrowLeft className="size-4" /> {children}
    </Link>
  );
}

/** Chargement d'une page entière. */
export function Chargement({ children = "Chargement…" }: { children?: ReactNode }) {
  return <div className="py-16 text-center text-sm text-muted-foreground">{children}</div>;
}

/** Message vide dans une section. */
export function Vide({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[13px] italic text-muted-foreground", className)}>{children}</p>;
}

// ── En-tête de fiche ──────────────────────────────────────────────────────────

export type ItemMenu = {
  label: string;
  onClick: () => void;
  icone?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
};

/** Bouton « … » qui ouvre un petit menu d'actions rares ou destructives. */
export function MenuPlus({ items, label = "Plus d'actions" }: { items: ItemMenu[]; label?: string }) {
  const [ouvert, setOuvert] = useState(false);
  if (items.length === 0) return null;
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOuvert((o) => !o)}
        aria-expanded={ouvert}
        aria-label={label}
        className={cn(BTN_SECONDAIRE, "w-9 justify-center px-0")}
      >
        <MoreHorizontal className="size-4" />
      </button>
      {ouvert && (
        <>
          <button type="button" aria-label="Fermer le menu" className="fixed inset-0 z-10 cursor-default" onClick={() => setOuvert(false)} />
          <div className="absolute right-0 z-20 mt-1.5 flex w-56 flex-col overflow-hidden rounded-xl border border-border bg-card py-1 shadow-soft">
            {items.map((it) => (
              <button
                key={it.label}
                type="button"
                disabled={it.disabled}
                onClick={() => { setOuvert(false); it.onClick(); }}
                className={cn(
                  "inline-flex items-center gap-2 px-4 py-2.5 text-left text-[13px] hover:bg-muted disabled:opacity-50",
                  it.danger ? "text-avisdoc-coral" : "text-avisdoc-ink",
                )}
              >
                {it.icone}
                {it.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Initiales d'un nom (« Jeanne Martin » → « JM »). */
export function initialesDe(...parts: (string | null | undefined)[]): string {
  const mots = parts.flatMap((p) => (p ?? "").trim().split(/\s+/)).filter(Boolean);
  if (mots.length === 0) return "?";
  if (mots.length === 1) return mots[0].slice(0, 2).toUpperCase();
  return `${mots[0][0]}${mots[mots.length - 1][0]}`.toUpperCase();
}

/**
 * En-tête d'une fiche : avatar à initiales (ou visuel), titre, badges d'état, ligne de
 * contexte, actions à droite et menu « … ». `children` se place dessous (parcours…).
 */
export function EnTeteFiche({
  initiales,
  visuel,
  titre,
  badges,
  sousTitre,
  actions,
  menu,
  children,
}: {
  initiales?: string;
  visuel?: ReactNode;
  titre: ReactNode;
  badges?: ReactNode;
  sousTitre?: ReactNode;
  actions?: ReactNode;
  menu?: ItemMenu[];
  children?: ReactNode;
}) {
  return (
    <Card className="flex flex-col gap-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          {visuel ?? (initiales !== undefined && (
            <div aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-full bg-avisdoc-teal-soft text-[18px] font-bold text-avisdoc-sage">
              {initiales}
            </div>
          ))}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              {typeof titre === "string" ? (
                <h1 className="font-display text-2xl font-semibold text-avisdoc-ink">{titre}</h1>
              ) : titre}
              {badges}
            </div>
            {sousTitre && <div className="mt-1 text-[13px] text-muted-foreground">{sousTitre}</div>}
          </div>
        </div>
        {(actions || (menu && menu.length > 0)) && (
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            {menu && <MenuPlus items={menu} />}
          </div>
        )}
      </div>
      {children}
    </Card>
  );
}

// ── Parcours et prochaine action ─────────────────────────────────────────────

export type Etape = { nom: string; fait: boolean; detail?: string };

/** Parcours en étapes : barres pleines (faites), corail (en cours), grises (à venir). */
export function Parcours({ etapes, label, fige = false }: { etapes: Etape[]; label: string; fige?: boolean }) {
  const enCours = etapes.findIndex((e) => !e.fait);
  const cols = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-4", 5: "sm:grid-cols-5", 6: "sm:grid-cols-6" }[etapes.length] ?? "sm:grid-cols-5";
  return (
    <ol aria-label={label} className={cn("grid grid-cols-2 gap-x-2 gap-y-3", cols)}>
      {etapes.map((e, k) => (
        <li key={e.nom} className="flex flex-col gap-2">
          <div className={cn("h-1.5 rounded-full", e.fait ? "bg-avisdoc-teal" : k === enCours && !fige ? "bg-avisdoc-coral" : "bg-border")} />
          <div className={cn("text-[12.5px] font-semibold", e.fait || k === enCours ? "text-avisdoc-ink" : "text-muted-foreground")}>
            {e.nom}
            {e.detail && <span className="font-normal text-muted-foreground"> · {e.detail}</span>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export type Prochaine = {
  titre: string;
  detail?: ReactNode;
  bouton?: { label: string; onClick: () => void; disabled?: boolean; icone?: ReactNode };
};

/** Bandeau sombre « Prochaine action » : ce que l'équipe doit faire maintenant. */
export function ProchaineAction({ titre, detail, bouton, surtitre = "Prochaine action" }: Prochaine & { surtitre?: string }) {
  return (
    <section aria-labelledby="prochaine-action" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-avisdoc-ink px-5 py-4 text-white sm:px-6">
      <div className="min-w-0">
        <div className="text-[11px] font-bold uppercase tracking-wider text-sky-200">{surtitre}</div>
        <h2 id="prochaine-action" className="mt-0.5 text-[16.5px] font-semibold">{titre}</h2>
        {detail && <p className="mt-0.5 text-[13px] text-slate-300">{detail}</p>}
      </div>
      {bouton && (
        <button
          type="button"
          onClick={bouton.onClick}
          disabled={bouton.disabled}
          className="inline-flex h-11 items-center gap-1.5 rounded-full bg-avisdoc-teal px-5 text-[14px] font-bold text-white disabled:opacity-50"
        >
          {bouton.icone}
          {bouton.label}
        </button>
      )}
    </section>
  );
}

// ── Mise en page ─────────────────────────────────────────────────────────────

/** Deux colonnes : la principale s'étire, la latérale passe dessous sur petit écran. */
export function DeuxColonnes({ principale, laterale, largeurLaterale = 320 }: {
  principale: ReactNode;
  laterale: ReactNode;
  largeurLaterale?: number;
}) {
  return (
    <div className="flex flex-wrap items-start gap-5">
      <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-5">{principale}</div>
      <aside className="flex min-w-0 flex-col gap-5" style={{ flex: `1 1 ${largeurLaterale}px` }}>{laterale}</aside>
    </div>
  );
}

/** Une section en carte : libellé discret à gauche, action ou compteur à droite. */
export function Section({
  titre,
  action,
  children,
  className,
  id,
}: {
  titre: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <Card className={cn("p-5", className)}>
      <div id={id} className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <SectionLabel className="mb-0">{titre}</SectionLabel>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** Compteur discret à droite d'un titre de section. */
export function Compteur({ children }: { children: ReactNode }) {
  return <span className="text-[12.5px] text-muted-foreground">{children}</span>;
}

// ── Informations et indicateurs ──────────────────────────────────────────────

/** Liste de définitions à deux colonnes (libellé / valeur). */
export function ListeInfos({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("grid grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] gap-x-3 gap-y-2 text-[13px]", className)}>{children}</dl>;
}

/** Une ligne d'une `ListeInfos` ; « — » si vide. */
export function Info({ k, v }: { k: string; v?: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="m-0 min-w-0 break-words font-medium text-avisdoc-ink">{v || v === 0 ? v : "—"}</dd>
    </>
  );
}

/** Indicateur chiffré, avec barre de progression facultative. */
export function Indicateur({ titre, valeur, progression, detail, alerte = false, carte = false }: {
  titre: string;
  valeur: ReactNode;
  progression?: number;
  detail?: ReactNode;
  alerte?: boolean;
  /** Posé directement sur la page (et non dans une section) : fond de carte et ombre. */
  carte?: boolean;
}) {
  return (
    <div className={cn("flex flex-col gap-2 border border-border p-4", carte ? "rounded-2xl bg-card shadow-soft" : "rounded-xl")}>
      <span className="text-[12px] font-semibold text-muted-foreground">{titre}</span>
      <span className={cn("text-[20px] font-bold", alerte && progression === undefined ? "text-avisdoc-coral" : "text-avisdoc-ink")}>{valeur}</span>
      {progression !== undefined && (
        <div className="h-1.5 overflow-hidden rounded-full bg-border">
          <div className={cn("h-full rounded-full", alerte ? "bg-avisdoc-coral" : "bg-avisdoc-teal")} style={{ width: `${Math.max(0, Math.min(100, progression))}%` }} />
        </div>
      )}
      {detail && <span className="text-[12px] text-muted-foreground">{detail}</span>}
    </div>
  );
}

/** Grille d'indicateurs (2 à 4 par ligne). */
export function Indicateurs({ children, colonnes = 3 }: { children: ReactNode; colonnes?: 2 | 3 | 4 }) {
  return (
    <div className={cn("grid gap-3", colonnes === 2 ? "sm:grid-cols-2" : colonnes === 4 ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3")}>
      {children}
    </div>
  );
}

// ── Tableaux ─────────────────────────────────────────────────────────────────

/** Tableau bordé dans une section (en-tête grisé, lignes séparées). */
export function TableauBorde({ children, minWidth = 620 }: { children: ReactNode; minWidth?: number }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full border-collapse text-[13px]" style={{ minWidth }}>{children}</table>
    </div>
  );
}
/** Ligne d'en-tête d'un `TableauBorde`. */
export const TR_TETE = "bg-muted/50 text-left text-[12px] text-muted-foreground";
export const TH = "px-4 py-2.5 font-semibold";
export const TR = "border-t border-border/60 align-top";
export const TD = "px-4 py-3";

/** Tableau d'une page de liste (dans une carte, en-têtes en capitales). */
export const LISTE_TABLE = "w-full border-collapse";
export const LISTE_TR_TETE = "border-b border-border/60 text-left text-[11px] uppercase tracking-[0.05em] text-muted-foreground";
export const LISTE_TH = "px-2.5 py-3 font-bold first:pl-5 last:pr-5";
export const LISTE_TR = "border-b border-border/60 last:border-b-0 transition-colors hover:bg-muted/30";
export const LISTE_TD = "px-2.5 py-3 first:pl-5 last:pr-5";

/** Liste de lignes bordée (sans colonnes d'en-tête). */
export function ListeBordee({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("overflow-hidden rounded-xl border border-border [&>*]:border-b [&>*]:border-border/60 [&>*:last-child]:border-b-0", className)}>{children}</div>;
}

// ── Historique ───────────────────────────────────────────────────────────────

export type Evenement = { id: string; titre: ReactNode; quand?: ReactNode; detail?: ReactNode; alerte?: boolean };

/** Historique : les `initial` derniers évènements, « Tout voir » pour le reste. */
export function Historique({ evenements, titre = "Historique", initial = 4, vide = "Aucun événement." }: {
  evenements: Evenement[];
  titre?: string;
  initial?: number;
  vide?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const visibles = ouvert ? evenements : evenements.slice(0, initial);
  return (
    <Section
      titre={titre}
      action={evenements.length > initial && (
        <button type="button" onClick={() => setOuvert((o) => !o)} aria-expanded={ouvert} className={LIEN_ACTION}>
          {ouvert ? "Réduire" : `Tout voir (${evenements.length})`}
        </button>
      )}
    >
      {evenements.length === 0 ? (
        <Vide>{vide}</Vide>
      ) : (
        <ol className="flex flex-col gap-3">
          {visibles.map((h) => (
            <li key={h.id} className="grid grid-cols-[10px_minmax(0,1fr)] gap-2.5 text-[13px]">
              <span aria-hidden="true" className={cn("mt-1.5 size-2 rounded-full", h.alerte ? "bg-avisdoc-coral" : "bg-avisdoc-teal")} />
              <div className="min-w-0">
                <div className={cn("font-semibold", h.alerte ? "text-avisdoc-coral" : "text-avisdoc-ink")}>{h.titre}</div>
                {h.quand && <div className="text-[12px] text-muted-foreground">{h.quand}</div>}
                {h.detail && <div className={cn("break-words text-[12px]", h.alerte ? "text-avisdoc-coral" : "text-muted-foreground")}>{h.detail}</div>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

/** Date-heure courte d'un évènement (« 02 déc., 14:05 »). */
export function quandCourt(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

// ── Filtres de liste ─────────────────────────────────────────────────────────

/** Pastilles de vue d'une liste (Tous, Actifs…) avec leur compteur. */
export function Vues<K extends string>({ vues, active, onChange }: {
  vues: { key: K; label: string; n?: number }[];
  active: K;
  onChange: (k: K) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {vues.map((v) => {
        const on = v.key === active;
        return (
          <button
            key={v.key}
            type="button"
            onClick={() => onChange(v.key)}
            aria-pressed={on}
            className={cn(
              "rounded-full border px-4 py-2 text-[13px] font-semibold transition-colors",
              on ? "border-avisdoc-ink bg-avisdoc-ink text-white" : "border-border bg-card text-muted-foreground hover:text-avisdoc-ink",
            )}
          >
            {v.label}
            {v.n !== undefined && <span className={cn("ml-1.5 text-[11.5px]", on ? "text-white/70" : "text-muted-foreground/70")}>{v.n}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Champ de recherche arrondi d'une page de liste. */
export function Recherche({ value, onChange, placeholder, label, className }: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label: string;
  className?: string;
}) {
  return (
    <label className={cn("relative w-full sm:w-72", className)}>
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-10 w-full rounded-full border border-border bg-card pl-9 pr-4 text-[13px] outline-none focus:border-avisdoc-teal"
      />
    </label>
  );
}

/** Barre au-dessus d'une liste : vues à gauche, recherche et options à droite. */
export function BarreListe({ children }: { children: ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-center justify-between gap-3">{children}</div>;
}

/** Message centré sous un tableau de liste (vide, chargement). */
export function EtatListe({ children }: { children: ReactNode }) {
  return <div className="px-5 py-10 text-center text-sm text-muted-foreground">{children}</div>;
}

/** Bandeau d'erreur d'une page. */
export function Erreur({ children, className }: { children: ReactNode; className?: string }) {
  return <p role="alert" className={cn("rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700", className)}>{children}</p>;
}

export { Badge, Card, SectionLabel };
