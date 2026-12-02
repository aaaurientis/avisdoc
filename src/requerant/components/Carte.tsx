// Une carte du portail : titre en capitales et pastille « Fait » quand l'étape est terminée.

import type { ReactNode } from "react";
import { Check } from "lucide-react";

export default function Carte({ titre, fait, children }: { titre: string; fait?: boolean; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
      <div className="flex items-center gap-2">
        <div className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">{titre}</div>
        {fait && (
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
            <Check className="size-3" /> Fait
          </span>
        )}
      </div>
      {children}
    </div>
  );
}
