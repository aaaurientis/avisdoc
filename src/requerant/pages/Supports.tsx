// Onglet « Supports » : documents mis à disposition par l'équipe AvisDoc
// (Hub › Documents, case « Espace requérant »), regroupés par catégorie.
import { useEffect, useState } from "react";
import { Download, FileText } from "lucide-react";
import { portalRepo, type Support } from "../lib/repo";
import { frDate } from "../lib/dates";

export default function Supports() {
  const [supports, setSupports] = useState<Support[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    portalRepo.supports()
      .then(setSupports)
      .catch((e) => setErreur(e instanceof Error ? e.message : "Supports indisponibles pour le moment."));
  }, []);

  if (erreur) return <p className="rounded-2xl bg-rose-50 p-4 text-[14px] text-rose-700">{erreur}</p>;
  if (!supports) return <p className="py-10 text-center text-[14px] text-muted-foreground">Chargement…</p>;
  if (supports.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-center text-[14px] text-muted-foreground shadow-soft">
        Aucun support pour l'instant. L'équipe AvisDoc y déposera les documents utiles à vos journées de dépistage.
      </div>
    );
  }

  const groupes = new Map<string, Support[]>();
  for (const s of supports) groupes.set(s.categorie || "Documents", [...(groupes.get(s.categorie || "Documents") ?? []), s]);

  return (
    <div className="flex flex-col gap-5">
      <p className="text-[14px] text-muted-foreground">
        Documents mis à votre disposition par l'équipe AvisDoc : procédures, fiches pratiques, supports de journée.
      </p>
      {[...groupes].map(([cat, docs]) => (
        <section key={cat} aria-label={cat} className="flex flex-col gap-2">
          <h2 className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">{cat}</h2>
          {docs.map((d) => (
            <div key={d.id} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft">
              <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-avisdoc-teal-soft text-avisdoc-sage">
                <FileText className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="break-words text-[14px] font-semibold text-avisdoc-ink">{d.nom}</div>
                <div className="text-[12.5px] text-muted-foreground">
                  {[d.ext, d.taille, d.majLe && `mis à jour le ${frDate(d.majLe.slice(0, 10))}`].filter(Boolean).join(" · ")}
                </div>
              </div>
              {d.url ? (
                <a
                  href={d.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-avisdoc-teal px-4 py-2 text-[13px] font-bold text-white"
                >
                  <Download className="size-4" /> <span className="hidden sm:inline">Télécharger</span>
                </a>
              ) : (
                <span className="shrink-0 text-[12.5px] text-muted-foreground">Indisponible</span>
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
