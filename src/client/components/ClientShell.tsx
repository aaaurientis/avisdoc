// Coquille de l'espace client : sidebar + zone de contenu.
// Reprend exactement le design du back-office (Sidebar admin) : mêmes tokens,
// même logo, mêmes états actifs. La nav et le pied diffèrent (contexte client).
import { NavLink } from "react-router-dom";
import { BarChart3, CalendarDays, FileText, Mail, Power } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import AvisdocLogo from "@/components/AvisdocLogo";
import { cn } from "@/lib/utils";
import { Avatar } from "../../admin/components/ui";
import { supabase } from "../lib/supabase";
import { journeesRepo, suivreJournees, type ListeJournees } from "../lib/journees";
import { ficheComplete } from "../../../supabase/functions/_shared/fiche-logistique";

const NAV = [
  { to: "/", label: "Documents", icon: FileText, end: true },
  { to: "/journees", label: "Journées à venir", icon: CalendarDays, end: false },
  { to: "/statistiques", label: "Statistiques", icon: BarChart3, end: false },
  { to: "/emails", label: "E-mails", icon: Mail, end: false },
];

function initialesDe(nom: string, email: string): string {
  const parts = (nom || email).trim().split(/[\s@.]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase();
}

export default function ClientShell({
  email,
  clientNom,
  children,
}: {
  email: string;
  clientNom: string;
  children: ReactNode;
}) {
  const [logo, setLogo] = useState<string | null>(null);
  // Indicateur : fiches logistiques à remplir pour les journées à venir.
  const [aRemplir, setARemplir] = useState(0);
  useEffect(() => {
    journeesRepo.logo().then(setLogo).catch(() => setLogo(null));
    const compter = (d: ListeJournees) => setARemplir(d.journees.filter((j) => !j.passee && !ficheComplete(j.fiche)).length);
    const fin = suivreJournees(compter);
    journeesRepo.liste().then(compter).catch(() => setARemplir(0));
    return fin;
  }, []);

  return (
    <div className="hub-shell flex min-h-screen bg-background">
      <aside className="hub-sidebar sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-border bg-card px-4 py-6">
        <div className="flex flex-col gap-1.5 px-2.5 pb-6">
          <AvisdocLogo className="h-12 w-auto self-start" />
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Espace client
          </div>
          {logo && (
            <div className="mt-3 flex h-20 items-center justify-center rounded-2xl border border-border bg-white p-3">
              <img src={logo} alt={`Logo ${clientNom}`} className="max-h-full max-w-full object-contain" />
            </div>
          )}
        </div>

        <nav className="flex flex-col gap-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors",
                  isActive
                    ? "bg-avisdoc-ink text-white"
                    : "text-muted-foreground hover:bg-accent hover:text-avisdoc-ink",
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className="size-[18px]" strokeWidth={2.2} />
                  {label}
                  {to === "/journees" && aRemplir > 0 && (
                    <span
                      title={`${aRemplir} fiche${aRemplir > 1 ? "s" : ""} logistique${aRemplir > 1 ? "s" : ""} à remplir`}
                      aria-label={`${aRemplir} fiche${aRemplir > 1 ? "s" : ""} à remplir`}
                      className={cn(
                        "ml-auto inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold leading-5",
                        isActive ? "bg-white text-avisdoc-ink" : "bg-avisdoc-coral text-white",
                      )}
                    >
                      {aRemplir}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto flex items-center gap-2.5 border-t border-border pt-4">
          <Avatar
            initials={initialesDe(clientNom, email)}
            size={36}
            className="bg-avisdoc-teal text-white"
          />
          <div className="flex min-w-0 flex-col">
            <div className="truncate text-[13px] font-semibold text-avisdoc-ink">
              {clientNom}
            </div>
            <div className="truncate text-[11.5px] text-muted-foreground">
              {email}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void supabase.auth.signOut()}
            title="Se déconnecter"
            className="ml-auto rounded-lg p-1.5 text-muted-foreground transition-colors hover:text-avisdoc-coral"
          >
            <Power className="size-[18px]" />
          </button>
        </div>
      </aside>

      <main className="hub-content min-w-0 flex-1 px-9 py-8">{children}</main>
    </div>
  );
}
