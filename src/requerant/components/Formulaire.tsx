// Briques communes aux formulaires d'inscription du portail requérant :
// champ avec libellé toujours visible, en-tête de section numéroté avec l'état
// d'enregistrement, et barre d'enregistrement qui dit clairement où on en est.

import type { ReactNode } from "react";
import { AlertCircle, Check, ChevronDown, Loader2, Save } from "lucide-react";
import { cn } from "@/lib/utils";

export const inputCls =
  "w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-[14px] outline-none transition-colors focus:border-avisdoc-teal";

/** Champ avec son libellé au-dessus (reste lisible une fois rempli). */
export function Champ({ label, requis = true, vide, className, children }: {
  label: string;
  requis?: boolean;
  /** Affiche le champ en orange (requis et vide, après une première saisie). */
  vide?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-[12px] font-semibold text-muted-foreground">
        {label}
        {requis && <span className="text-rose-500"> *</span>}
      </span>
      <div className={cn(vide && "[&_input]:border-amber-400")}>{children}</div>
    </label>
  );
}

/** Liste déroulante au même style que les champs (rendu identique sur iOS/Safari). */
export function Select({ value, onChange, options }: {
  value: number | string;
  onChange: (v: string) => void;
  options: { value: number | string; label: string }[];
}) {
  return (
    <div className="relative">
      <select
        className={cn(inputCls, "appearance-none pr-9")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  );
}

const TON: Record<"ok" | "attente" | "alerte" | "neutre", string> = {
  ok: "bg-emerald-50 text-emerald-700",
  attente: "bg-amber-50 text-amber-700",
  alerte: "bg-rose-50 text-avisdoc-coral",
  neutre: "bg-muted text-muted-foreground",
};

/** Pastille libre (texte + ton). */
export function Pastille({ ton, children }: { ton: keyof typeof TON; children: ReactNode }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold", TON[ton])}>
      {ton === "ok" && <Check className="size-3" />}
      {ton === "alerte" && <AlertCircle className="size-3" />}
      {children}
    </span>
  );
}

export type EtatSaisie = "enregistre" | "modifie" | "vide";

/** Pastille d'état à droite du titre de section. */
export function PastilleEtat({ etat }: { etat: EtatSaisie }) {
  if (etat === "enregistre") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-emerald-700">
        <Check className="size-3" /> Enregistré
      </span>
    );
  }
  if (etat === "modifie") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-amber-700">
        <AlertCircle className="size-3" /> Non enregistré
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-[11.5px] font-semibold text-muted-foreground">
      À compléter
    </span>
  );
}

/** En-tête de section : numéro d'étape, titre, sous-titre et état. */
export function EnTeteSection({ numero, titre, sousTitre, etat, pastille }: {
  numero: number;
  titre: string;
  sousTitre?: string;
  etat?: EtatSaisie;
  /** Remplace la pastille d'état standard. */
  pastille?: ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-avisdoc-teal text-[12px] font-bold text-white">
            {numero}
          </span>
          <span className="font-display text-[15px] font-semibold text-avisdoc-ink">{titre}</span>
        </div>
        {pastille ?? (etat && <PastilleEtat etat={etat} />)}
      </div>
      {sousTitre && <p className="mt-1.5 text-[13px] text-muted-foreground">{sousTitre}</p>}
    </div>
  );
}

/** Bouton d'enregistrement + message d'état (ce qui manque, ou non enregistré). */
export function BarreEnregistrement({ libelle, busy, modifie, manquants, onEnregistrer, onAnnuler }: {
  libelle: string;
  busy: boolean;
  modifie: boolean;
  manquants: string[];
  onEnregistrer: () => void;
  onAnnuler?: () => void;
}) {
  const bloque = busy || !modifie || manquants.length > 0;
  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-border pt-4">
      {manquants.length > 0 ? (
        <p className="flex items-start gap-1.5 text-[12.5px] text-amber-700">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <span>À renseigner avant d'enregistrer : {manquants.join(", ")}.</span>
        </p>
      ) : modifie ? (
        <p className="flex items-center gap-1.5 text-[12.5px] text-amber-700">
          <AlertCircle className="size-3.5 shrink-0" /> Modifications non enregistrées : cliquez sur « {libelle} ».
        </p>
      ) : (
        <p className="flex items-center gap-1.5 text-[12.5px] text-emerald-700">
          <Check className="size-3.5 shrink-0" /> Tout est enregistré.
        </p>
      )}
      <div className="flex gap-2">
        {onAnnuler && (
          <button
            type="button"
            onClick={onAnnuler}
            disabled={busy}
            className="rounded-full border border-border px-5 py-2.5 text-[14px] font-semibold text-muted-foreground transition-colors hover:bg-accent disabled:opacity-50"
          >
            Annuler
          </button>
        )}
        <button
          type="button"
          onClick={onEnregistrer}
          disabled={bloque}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-avisdoc-teal px-5 py-2.5 text-[14px] font-bold text-white transition-colors disabled:opacity-40"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          {busy ? "Enregistrement…" : libelle}
        </button>
      </div>
    </div>
  );
}

/** Résumé replié d'une section enregistrée, avec les valeurs principales. */
export function ResumeEnregistre({ numero, titre, lignes, onModifier }: {
  numero: number;
  titre: string;
  lignes: string[];
  onModifier: () => void;
}) {
  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-5 py-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
            <Check className="size-3.5" />
          </span>
          <span className="font-display text-[15px] font-semibold text-avisdoc-ink">{titre}</span>
          <span className="sr-only">étape {numero}</span>
        </div>
        <button type="button" onClick={onModifier} className="text-[12.5px] font-semibold text-avisdoc-teal underline">
          Modifier
        </button>
      </div>
      <div className="mt-2 flex flex-col gap-0.5 pl-[34px] text-[13px] text-emerald-900/80">
        {lignes.filter(Boolean).map((l, k) => <span key={k}>{l}</span>)}
      </div>
    </div>
  );
}
