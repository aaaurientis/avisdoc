// Vue d'ensemble des espaces clients (client.avisdoc.fr) pour le menu Clients du Hub.
// Un espace = une ligne admin_clients : soit créée ici, indépendante du CRM (crm = 'espace'),
// soit une affaire du Pipeline qui a déjà un espace (utilisateurs ou domaines).
// La gestion fine reste dans EspaceClientCard.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabaseAdmin as sb } from "../data/supabaseAdmin";
import { devisRepo } from "./devisRepo";

export const CLIENT_APP_URL = "https://client.avisdoc.fr";

export interface ClientExistant { id: string; nom: string; detail: string }

export type EtatEspace = "actif" | "invite" | "a_configurer";

export interface EspaceResume {
  id: string;
  company: string;
  stage: string;
  /** Créé depuis le menu Clients, hors CRM. */
  independant: boolean;
  /** Client Qonto (Finance › Facturation) d'où vient l'espace. */
  qontoClientId: string | null;
  logo: boolean;
  espaceCreeLe: string | null;
  utilisateurs: number;
  connectes: number;
  derniereConnexion: string | null;
  domaines: string[];
  documents: number;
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
    const [cliRes, usrRes, domRes, docRes] = await Promise.all([
      sb.from("admin_clients").select("id, company, stage, crm, logo_path, espace_cree_le, qonto_client_id").is("deleted_at", null),
      sb.from("admin_client_espace_users").select("client_id, premiere_connexion_le"),
      sb.from("admin_client_domaines").select("client_id, domaine"),
      sb.from("admin_generated_docs").select("client_id"),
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

    return ((cliRes.data ?? []) as any[])
      .filter((c) => c.crm === "espace" || users.has(c.id) || domaines.has(c.id))
      .map((c): EspaceResume => {
        const u = users.get(c.id) ?? { n: 0, co: 0, der: null };
        return {
          id: c.id,
          company: c.company ?? "",
          stage: c.stage ?? "",
          independant: c.crm === "espace",
          qontoClientId: c.qonto_client_id ?? null,
          logo: !!c.logo_path,
          espaceCreeLe: c.espace_cree_le ?? null,
          utilisateurs: u.n,
          connectes: u.co,
          derniereConnexion: u.der,
          domaines: domaines.get(c.id) ?? [],
          documents: docs.get(c.id) ?? 0,
          etat: etatEspace(u.n, u.co),
        };
      })
      .sort((a, b) => a.company.localeCompare(b.company, "fr"));
  },

  async client(id: string): Promise<{ id: string; company: string; stage: string; crm: string } | null> {
    const { data } = await sb.from("admin_clients").select("id, company, stage, crm").eq("id", id).maybeSingle();
    return (data as any) ?? null;
  },

  /**
   * Crée un espace indépendant du CRM. Inséré puis passé à « Signé » : le déclencheur
   * de la base ouvre l'espace (espace_cree_le) et lance la génération des documents.
   */
  async creer(nom: string, qontoClientId: string | null = null): Promise<string> {
    const { data, error } = await sb.from("admin_clients")
      // pipeline_id est obligatoire en base : on laisse le pipeline par défaut (l'espace
      // reste hors des CRM, qui écartent crm = 'espace').
      .insert({ company: nom.trim(), crm: "espace", stage: "Nouveau", qonto_client_id: qontoClientId })
      .select("id").single();
    if (error) throw error;
    const id = (data as any).id as string;
    const maj = await sb.from("admin_clients").update({ stage: "Signé" }).eq("id", id);
    if (maj.error) throw maj.error;
    return id;
  },

  /** Clients existants : les clients Qonto (Finance › Facturation). */
  async clientsExistants(): Promise<ClientExistant[]> {
    const r = await devisRepo.apercuClients();
    return ((r?.clients ?? []) as any[])
      .map((c) => ({ id: c.id as string, nom: (c.name ?? "") as string, detail: [c.tax_id, c.ville].filter(Boolean).join(" · ") }))
      .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  },

  /**
   * Retire l'espace d'une affaire venue du CRM : utilisateurs (accès coupé), domaines,
   * documents générés et logo. L'affaire elle-même reste dans le CRM.
   */
  async retirer(clientId: string): Promise<void> {
    for (const table of ["admin_client_espace_users", "admin_client_domaines", "admin_generated_docs", "admin_generation_jobs"]) {
      const { error } = await sb.from(table).delete().eq("client_id", clientId);
      if (error) throw error;
    }
    const { error } = await sb.from("admin_clients")
      .update({ logo_path: null, logo_sha256: null, espace_cree_le: null }).eq("id", clientId);
    if (error) throw error;
  },

  async renommer(id: string, nom: string): Promise<void> {
    const { error } = await sb.from("admin_clients").update({ company: nom.trim() }).eq("id", id);
    if (error) throw error;
  },
};
