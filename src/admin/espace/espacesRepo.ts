// Vue d'ensemble des espaces clients (client.avisdoc.fr) pour le menu Clients du Hub.
// Une ligne par affaire du Pipeline qui a un espace (utilisateur, domaine ou espace créé)
// ou qui est signée (espace à configurer). Lecture seule : la gestion fine reste dans
// EspaceClientCard / RendezVousCard.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabaseAdmin as sb } from "../data/supabaseAdmin";

export type EtatEspace = "actif" | "invite" | "a_configurer";

export interface EspaceResume {
  id: string;
  company: string;
  stage: string;
  logo: boolean;
  espaceCreeLe: string | null;
  utilisateurs: number;
  connectes: number;
  derniereConnexion: string | null;
  domaines: string[];
  documents: number;
  prochaineJournee: { date: string; lieu: string } | null;
  etat: EtatEspace;
}

/** État d'un espace : actif dès qu'un utilisateur s'est connecté. */
export function etatEspace(utilisateurs: number, connectes: number): EtatEspace {
  if (connectes > 0) return "actif";
  if (utilisateurs > 0) return "invite";
  return "a_configurer";
}

export const espacesRepo = {
  async liste(): Promise<EspaceResume[]> {
    const today = new Date().toISOString().slice(0, 10);
    const [cliRes, usrRes, domRes, docRes, jouRes] = await Promise.all([
      sb.from("admin_clients").select("id, company, stage, logo_path, espace_cree_le").is("deleted_at", null),
      sb.from("admin_client_espace_users").select("client_id, premiere_connexion_le"),
      sb.from("admin_client_domaines").select("client_id, domaine"),
      sb.from("admin_generated_docs").select("client_id"),
      sb.from("admin_journees").select("client_id, date, lieu").gte("date", today).order("date", { ascending: true }),
    ]);
    if (cliRes.error) throw cliRes.error;

    const users = new Map<string, { n: number; co: number; der: string | null }>();
    for (const u of (usrRes.data ?? []) as any[]) {
      const cur = users.get(u.client_id) ?? { n: 0, co: 0, der: null };
      cur.n += 1;
      if (u.premiere_connexion_le) {
        cur.co += 1;
        if (!cur.der || u.premiere_connexion_le > cur.der) cur.der = u.premiere_connexion_le;
      }
      users.set(u.client_id, cur);
    }
    const domaines = new Map<string, string[]>();
    for (const d of (domRes.data ?? []) as any[]) domaines.set(d.client_id, [...(domaines.get(d.client_id) ?? []), d.domaine]);
    const docs = new Map<string, number>();
    for (const d of (docRes.data ?? []) as any[]) docs.set(d.client_id, (docs.get(d.client_id) ?? 0) + 1);
    const journees = new Map<string, { date: string; lieu: string }>();
    for (const j of (jouRes.data ?? []) as any[]) if (!journees.has(j.client_id)) journees.set(j.client_id, { date: j.date, lieu: j.lieu ?? "" });

    return ((cliRes.data ?? []) as any[])
      .filter((c) => c.stage === "Signé" || users.has(c.id) || domaines.has(c.id) || c.espace_cree_le)
      .map((c): EspaceResume => {
        const u = users.get(c.id) ?? { n: 0, co: 0, der: null };
        return {
          id: c.id,
          company: c.company ?? "",
          stage: c.stage ?? "",
          logo: !!c.logo_path,
          espaceCreeLe: c.espace_cree_le ?? null,
          utilisateurs: u.n,
          connectes: u.co,
          derniereConnexion: u.der,
          domaines: domaines.get(c.id) ?? [],
          documents: docs.get(c.id) ?? 0,
          prochaineJournee: journees.get(c.id) ?? null,
          etat: etatEspace(u.n, u.co),
        };
      })
      .sort((a, b) => a.company.localeCompare(b.company, "fr"));
  },

  async client(id: string): Promise<{ id: string; company: string; stage: string } | null> {
    const { data } = await sb.from("admin_clients").select("id, company, stage").eq("id", id).maybeSingle();
    return (data as any) ?? null;
  },
};
