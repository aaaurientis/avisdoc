// Menu Clients › Espaces clients : les espaces client.avisdoc.fr de chaque client
// (utilisateurs, connexions, documents, journées), et la fiche de gestion d'un espace.
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ExternalLink, Search } from "lucide-react";
import { Badge, Card, PageHeader, SectionLabel } from "../components/ui";
import { frDate } from "../lib/format";
import { cn } from "@/lib/utils";
import EspaceClientCard from "../espace/EspaceClientCard";
import RendezVousCard from "../espace/RendezVousCard";
import { CLIENT_APP_URL } from "../espace/rdvRepo";
import { espacesRepo, type EspaceResume, type EtatEspace } from "../espace/espacesRepo";

const ETAT: Record<EtatEspace, { label: string; cls: string }> = {
  actif: { label: "Actif", cls: "bg-emerald-100 text-emerald-700" },
  invite: { label: "Invité, jamais connecté", cls: "bg-amber-100 text-amber-800" },
  a_configurer: { label: "À configurer", cls: "bg-slate-100 text-slate-600" },
};

type Vue = "tous" | EtatEspace;
const VUES: { key: Vue; label: string }[] = [
  { key: "tous", label: "Tous" },
  { key: "actif", label: "Actifs" },
  { key: "invite", label: "Jamais connectés" },
  { key: "a_configurer", label: "À configurer" },
];

const BOUTON_SITE =
  "inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-[13px] font-semibold text-avisdoc-ink transition-colors hover:border-avisdoc-teal";

export default function EspacesClients() {
  const [items, setItems] = useState<EspaceResume[]>([]);
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [vue, setVue] = useState<Vue>("tous");
  const [q, setQ] = useState("");

  useEffect(() => {
    espacesRepo.liste()
      .then(setItems)
      .catch((e) => setErreur(e instanceof Error ? e.message : "Lecture impossible."))
      .finally(() => setLoading(false));
  }, []);

  const compte = (v: Vue) => (v === "tous" ? items.length : items.filter((i) => i.etat === v).length);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return items
      .filter((i) => vue === "tous" || i.etat === vue)
      .filter((i) => !t || i.company.toLowerCase().includes(t) || i.domaines.some((d) => d.includes(t)));
  }, [items, vue, q]);

  return (
    <div>
      <PageHeader
        title="Espaces clients"
        subtitle={`${items.length} client${items.length > 1 ? "s" : ""} · ${compte("actif")} espace${compte("actif") > 1 ? "s" : ""} actif${compte("actif") > 1 ? "s" : ""} sur client.avisdoc.fr`}
        action={
          <a href={CLIENT_APP_URL} target="_blank" rel="noopener noreferrer" className={BOUTON_SITE}>
            <ExternalLink className="size-4" /> Ouvrir client.avisdoc.fr
          </a>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {VUES.map((v) => (
            <button
              key={v.key}
              type="button"
              onClick={() => setVue(v.key)}
              aria-pressed={vue === v.key}
              className={cn(
                "rounded-full border px-4 py-2 text-[13px] font-semibold transition-colors",
                vue === v.key ? "border-avisdoc-ink bg-avisdoc-ink text-white" : "border-border bg-card text-muted-foreground hover:text-avisdoc-ink",
              )}
            >
              {v.label} <span className="ml-1 opacity-70">{compte(v.key)}</span>
            </button>
          ))}
        </div>
        <label className="relative w-full sm:w-72">
          <span className="sr-only">Rechercher un client</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Rechercher un client, un domaine…"
            className="w-full rounded-full border border-border bg-card py-2 pl-9 pr-4 text-[13px] outline-none focus:border-avisdoc-teal"
          />
        </label>
      </div>

      {erreur && <p className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{erreur}</p>}

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-border/60 text-left text-[11px] uppercase tracking-[0.05em] text-muted-foreground">
              <th scope="col" className="w-[26%] px-5 py-3 font-bold">Client</th>
              <th scope="col" className="px-2.5 py-3 font-bold">Espace</th>
              <th scope="col" className="px-2.5 py-3 font-bold">Utilisateurs</th>
              <th scope="col" className="px-2.5 py-3 font-bold">Domaines</th>
              <th scope="col" className="px-2.5 py-3 font-bold">Documents</th>
              <th scope="col" className="px-5 py-3 font-bold">Prochaine journée</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="border-b border-border/60 last:border-b-0 hover:bg-muted/40">
                <td className="px-5 py-3">
                  <Link to={`/espace-clients/${c.id}`} className="block font-semibold text-avisdoc-ink hover:text-avisdoc-teal hover:underline">
                    {c.company || "Sans nom"}
                  </Link>
                  <span className="text-[12px] text-muted-foreground">
                    {c.stage}{!c.logo && " · sans logo"}
                  </span>
                </td>
                <td className="px-2.5 py-3"><Badge className={ETAT[c.etat].cls}>{ETAT[c.etat].label}</Badge></td>
                <td className="px-2.5 py-3">
                  {c.utilisateurs ? (
                    <>
                      <span className="font-semibold text-avisdoc-ink">{c.connectes} / {c.utilisateurs}</span>
                      <span className="text-muted-foreground"> connecté{c.connectes > 1 ? "s" : ""}</span>
                      {c.derniereConnexion && (
                        <span className="block text-[12px] text-muted-foreground">dernière 1re connexion le {frDate(c.derniereConnexion.slice(0, 10))}</span>
                      )}
                    </>
                  ) : (
                    <span className="text-muted-foreground">Aucun</span>
                  )}
                </td>
                <td className="px-2.5 py-3 text-muted-foreground">{c.domaines.join(", ") || "—"}</td>
                <td className="px-2.5 py-3 text-muted-foreground">{c.documents || "—"}</td>
                <td className="px-5 py-3 text-muted-foreground">
                  {c.prochaineJournee ? `${frDate(c.prochaineJournee.date)}${c.prochaineJournee.lieu ? ` · ${c.prochaineJournee.lieu}` : ""}` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && rows.length === 0 && (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            {items.length === 0
              ? "Aucun espace client. Un espace se prépare dès qu'une affaire passe en « Signé » au Pipeline."
              : "Aucun client dans cette vue."}
          </p>
        )}
        {loading && <p className="px-5 py-10 text-center text-sm text-muted-foreground">Chargement…</p>}
      </Card>
    </div>
  );
}

/** Fiche de gestion d'un espace client : logo, domaines, utilisateurs, documents, rendez-vous. */
export function EspaceClientFiche() {
  const { id } = useParams<{ id: string }>();
  const [client, setClient] = useState<{ id: string; company: string; stage: string } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    espacesRepo.client(id).then(setClient).finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="py-16 text-center text-sm text-muted-foreground">Chargement…</div>;
  if (!client) {
    return (
      <div className="py-16 text-center text-sm text-muted-foreground">
        Client introuvable. <Link to="/espace-clients" className="text-avisdoc-teal hover:underline">← Espaces clients</Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Link to="/espace-clients" className="inline-flex items-center gap-1.5 self-start text-[13px] font-semibold text-muted-foreground transition-colors hover:text-avisdoc-ink">
        <ArrowLeft className="size-4" /> Espaces clients
      </Link>
      <Card className="flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold text-avisdoc-ink">{client.company}</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">Espace client sur client.avisdoc.fr · affaire « {client.stage} » au Pipeline</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/crm/${client.id}`} className={BOUTON_SITE}>Ouvrir l'affaire</Link>
          <a href={CLIENT_APP_URL} target="_blank" rel="noopener noreferrer" className={BOUTON_SITE}>
            <ExternalLink className="size-4" /> client.avisdoc.fr
          </a>
        </div>
      </Card>
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-5">
          <EspaceClientCard clientId={client.id} clientName={client.company} />
        </div>
        <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-5">
          <SectionLabel className="sr-only">Rendez-vous</SectionLabel>
          <RendezVousCard clientId={client.id} />
        </div>
      </div>
    </div>
  );
}
