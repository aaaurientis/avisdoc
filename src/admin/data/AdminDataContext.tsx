// État applicatif du back-office : contacts, projets CRM, documents, réglages.
// L'état vit ici (transitions optimistes) ; la persistance passe par le repo
// (mock ou Supabase selon la config). Les erreurs de persistance sont notifiées
// via toast sans bloquer l'UI.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { espaceRepo } from "../espace/espaceRepo";
import type {
  Account,
  AccountField,
  ActiviteContact,
  ActivityItem,
  Client,
  ContactType,
  DocCategory,
  DocItem,
  FieldType,
  NetworkContact,
  Pipeline,
  PipelineStage,
  Stage,
  StageTone,
  Suivi,
} from "../types";
import { docStoragePath, extFromName, humanSize, todayLabel, uid } from "../lib/format";
import { ADMIN_BACKEND } from "../lib/config";
import { etapeQuiSigne, STAGES_DEFAUT } from "../lib/ui-tokens";
import { deplacerColonne, nomPris, positionSuivante } from "../lib/colonnes";
import { logAudit } from "../lib/audit";
import { MockRepo, type AdminRepo, type AdminSnapshot } from "./repo";
import { SupabaseRepo } from "./supabaseRepo";
import { supabaseAdmin } from "./supabaseAdmin";
import { useAuth } from "../auth/AuthContext";

function makeRepo(): AdminRepo {
  return ADMIN_BACKEND === "supabase" ? new SupabaseRepo() : new MockRepo();
}

function todayLong(): string {
  return new Date().toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

interface DataValue {
  loading: boolean;
  contacts: NetworkContact[];
  clients: Client[];
  docs: DocItem[];
  docTree: DocCategory[];
  docTags: string[];
  activity: ActivityItem[];

  getClient: (id: string) => Client | undefined;

  addContact: (input: {
    name: string; email: string; type: ContactType; types?: ContactType[];
    role?: string; ville?: string; adresse?: string; tel?: string; notes?: string;
    prenom?: string; nom?: string; rpps?: string; profession?: string;
    specialite?: string; structure?: string; codePostal?: string; source?: string;
    savoirFaire?: string[]; diplomes?: string[]; activites?: ActiviteContact[];
    fhirBrut?: unknown;
  }) => void;
  updateContact: (contact: NetworkContact) => void;
  deleteContact: (id: string) => void;
  /** Mémorise les coordonnées géocodées d'un contact (cache carte). */
  setContactGeo: (id: string, lat: number, lng: number) => void;

  addClient: (client: Client) => Promise<boolean>;
  /** Relit tout depuis la base : après une mise à la corbeille, par exemple. */
  rafraichir: () => Promise<void>;
  updateClientFields: (id: string, fields: Partial<Client>) => void;
  /** Change l'étape d'une affaire. Entrer dans la dernière colonne vaut signature. */
  setClientStage: (id: string, stage: Stage) => void;
  deleteClient: (id: string) => Promise<void>;
  addProjectContact: (clientId: string, input: { prenom: string; nom: string; role: string; email: string }) => void;
  removeProjectContact: (clientId: string, contactId: string) => void;
  addProjectDoc: (clientId: string, name: string) => void;
  removeProjectDoc: (clientId: string, docId: string) => void;
  addSuivi: (clientId: string, input: { text: string; deadline: string | null }) => void;
  toggleSuivi: (clientId: string, suiviId: string) => void;
  removeSuivi: (clientId: string, suiviId: string) => void;

  importDoc: (file: File, parent: string, sub: string, tags: string[]) => Promise<void>;
  newDocVersion: (id: string, file: File) => Promise<void>;
  downloadDoc: (id: string) => Promise<void>;
  /** URL signée d'un document : download=false pour l'aperçu en ligne. */
  documentUrl: (id: string, download?: boolean) => Promise<string | null>;
  setDocCategory: (id: string, parent: string, sub: string) => void;
  deleteDoc: (id: string) => void;

  // Colonnes du pipeline (migration 0023)
  stages: PipelineStage[];
  /** Les tableaux, dans l'ordre où ils ont été créés (migration 0050). */
  pipelines: Pipeline[];
  createPipeline: (p: Pipeline, colonnes: PipelineStage[]) => void;
  updatePipeline: (id: string, champs: Partial<Pipeline>) => void;
  deletePipeline: (id: string) => void;
  addStage: (label: string, tone: StageTone, pipelineId: string) => void;
  renameStage: (id: string, nouveau: string) => void;
  setStageTone: (id: string, tone: StageTone) => void;
  /** Supprime une colonne ; ses fiches partent vers `versLabel` (obligatoire si elle n'est pas vide). */
  deleteStage: (id: string, versLabel: string | null) => void;
  moveStage: (id: string, sens: -1 | 1) => void;

  // Fichier client (migration 0024)
  accounts: Account[];
  accountFields: AccountField[];
  /** Rend `true` une fois la fiche réellement écrite en base — l'appelant peut en dépendre. */
  addAccount: (fiche: { name: string; signedOn: string | null; sector: string | null; data: Record<string, string>; clientId?: string | null; crm?: string }) => Promise<boolean>;
  /** Écrit une case : `key` est celle de la colonne (les trois du socle ont leur champ propre). */
  setAccountCell: (id: string, key: string, value: string) => void;
  /** Enregistre une fiche entière (formulaire de modification), en une seule écriture. */
  saveAccount: (id: string, valeurs: { name: string; signedOn: string | null; sector: string | null; data: Record<string, string> }) => void;
  deleteAccount: (id: string) => void;
  addManyAccounts: (fiches: { name: string; signedOn: string | null; sector: string | null; data: Record<string, string> }[]) => void;
  addField: (label: string, type: FieldType) => void;
  /** Crée les colonnes manquantes ; rend la clé de chaque libellé demandé. */
  addFields: (demandes: { label: string; type: FieldType }[]) => Map<string, string>;
  renameField: (id: string, label: string) => void;
  moveField: (id: string, sens: -1 | 1) => void;
  deleteField: (id: string) => void;

  // Arborescence documentaire (catégories → sous-catégories)
  addCategory: (name: string) => void;
  removeCategory: (name: string) => void;
  addSubType: (parent: string, name: string) => void;
  removeSubType: (parent: string, name: string) => void;
  /** Renomme une catégorie (répercuté sur les sous-catégories et les documents). */
  renameCategory: (oldName: string, newName: string) => void;
  /** Renomme une sous-catégorie (répercuté sur les documents). */
  renameSubType: (parent: string, oldName: string, newName: string) => void;
  /** Déplace une catégorie dans l'ordre (dir = -1 monter, +1 descendre). */
  moveCategory: (name: string, dir: -1 | 1) => void;
  /** Déplace une sous-catégorie dans l'ordre. */
  moveSubType: (parent: string, name: string, dir: -1 | 1) => void;

  // Tags standardisés
  setDocTags: (id: string, tags: string[]) => void;
  setDocEspaceRequerant: (id: string, on: boolean) => void;
  addTag: (name: string) => void;
  removeTag: (name: string) => void;
}

const DataContext = createContext<DataValue | null>(null);

export function AdminDataProvider({ children }: { children: ReactNode }) {
  const { user, status } = useAuth();
  const repoRef = useRef<AdminRepo>(makeRepo());
  const repo = repoRef.current;

  const [loading, setLoading] = useState(true);
  const [contacts, setContacts] = useState<NetworkContact[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [docTree, setDocTree] = useState<DocCategory[]>([]);
  const [docTags, setDocTagsState] = useState<string[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [stages, setStages] = useState<PipelineStage[]>(STAGES_DEFAUT);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountFields, setAccountFields] = useState<AccountField[]>([]);

  const applySnapshot = useCallback((snap: AdminSnapshot) => {
    setContacts(snap.contacts);
    setClients(snap.clients);
    setDocs(snap.docs);
    setDocTree(snap.docTree);
    setDocTagsState(snap.docTags);
    setActivity(snap.activity);
    setStages(snap.stages);
    setPipelines(snap.pipelines);
    setAccounts(snap.accounts);
    setAccountFields(snap.accountFields);
  }, []);

  // Recharge silencieuse (utilisée par le temps réel).
  const reload = useCallback(async () => {
    try {
      applySnapshot(await repo.load());
    } catch (e) {
      console.error(e);
    }
  }, [repo, applySnapshot]);

  // Chargement initial quand l'utilisateur est authentifié.
  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    setLoading(true);
    repo
      .load()
      .then((snap) => active && applySnapshot(snap))
      .catch((e) => {
        console.error(e);
        toast.error("Impossible de charger les données.");
        void logAudit({
          actorEmail: user?.email ?? "",
          category: "error",
          action: "load_error",
          success: false,
          detail: { message: String((e as Error)?.message ?? e).slice(0, 300) },
        });
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [status, repo, applySnapshot, user]);

  // Temps réel (Supabase) : dès qu'un collègue ajoute/modifie/supprime une
  // donnée, on recharge (débounce) — la RLS n'expose que les @avisdoc.fr.
  useEffect(() => {
    if (status !== "authenticated" || ADMIN_BACKEND !== "supabase") return;
    const tables = [
      "admin_network_contacts", "admin_clients", "admin_client_contacts",
      "admin_client_docs", "admin_suivis", "admin_documents",
      "admin_doc_types", "admin_doc_tags", "admin_activity",
    ];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bump = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void reload(), 400);
    };
    let channel = supabaseAdmin.channel("admin-db-changes");
    for (const table of tables) {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        bump,
      );
    }
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      void supabaseAdmin.removeChannel(channel);
    };
  }, [status, reload]);

  // Persistance best-effort : notifie en cas d'échec, sans rollback (optimiste).
  const persist = useCallback((op: () => Promise<void>): Promise<boolean> => {
    return op().then(() => true).catch((e) => {
      console.error(e);
      toast.error("La modification n'a pas pu être enregistrée.");
      void logAudit({
        actorEmail: user?.email ?? "",
        category: "error",
        action: "persist_error",
        success: false,
        detail: { message: String((e as Error)?.message ?? e).slice(0, 300) },
      });
      return false;
    });
  }, [user]);

  const getClient = useCallback(
    (id: string) => clients.find((c) => c.id === id),
    [clients],
  );

  // --- Annuaire ---
  const addContact: DataValue["addContact"] = useCallback(
    ({ name, email, type, types, role, ville, adresse, tel, notes, ...structure }) => {
      const roles = types?.length ? types : [type];
      const contact: NetworkContact = {
        id: uid(),
        name: name.trim() || "Nouveau contact",
        role: role?.trim() ?? "",
        type: roles[0],
        types: roles,
        statut: "En attente",
        ville: ville?.trim() ?? "",
        adresse: adresse?.trim() ?? "",
        email: email.trim(),
        tel: tel?.trim() ?? "",
        last: todayLabel(),
        notes: notes?.trim() ?? "",
        ...structure,
      };
      setContacts((prev) => [contact, ...prev]);
      persist(() => repo.createContact(contact));
    },
    [persist, repo],
  );

  const updateContact: DataValue["updateContact"] = useCallback(
    (contact) => {
      setContacts((prev) => prev.map((c) => (c.id === contact.id ? contact : c)));
      persist(() => repo.updateContact(contact));
    },
    [persist, repo],
  );

  const deleteContact: DataValue["deleteContact"] = useCallback(
    (id) => {
      setContacts((prev) => prev.filter((c) => c.id !== id));
      persist(() => repo.deleteContact(id));
    },
    [persist, repo],
  );

  const setContactGeo: DataValue["setContactGeo"] = useCallback(
    (id, lat, lng) => {
      setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, lat, lng } : c)));
      persist(() => repo.setContactGeo(id, lat, lng));
    },
    [persist, repo],
  );

  // --- Projets CRM ---
  /**
   * Ajouter une affaire. Rend `false` si l'écriture en base a échoué : celui qui
   * doit enchaîner — poser converted_client_id sur le prospect, rattacher un
   * contact — attend la réponse, sinon la clé étrangère pointe dans le vide.
   */
  const addClient: DataValue["addClient"] = useCallback(
    (client) => {
      setClients((prev) => [...prev, client]);
      return persist(() => repo.createClient(client));
    },
    [persist, repo],
  );

  const updateClientFields: DataValue["updateClientFields"] = useCallback(
    (id, fields) => {
      setClients((prev) => prev.map((c) => (c.id === id ? { ...c, ...fields } : c)));
      persist(() => repo.updateClientFields(id, fields));
    },
    [persist, repo],
  );

  const addProjectContact: DataValue["addProjectContact"] = useCallback(
    (clientId, input) => {
      const prenom = input.prenom.trim();
      const nom = input.nom.trim();
      const pc = {
        id: uid(),
        name: [prenom, nom].filter(Boolean).join(" "),
        prenom,
        nom,
        role: input.role.trim() || "Contact",
        email: input.email.trim() || "—",
        tel: "—",
      };
      setClients((prev) =>
        prev.map((c) => (c.id === clientId ? { ...c, contacts: [...c.contacts, pc] } : c)),
      );
      persist(() => repo.addProjectContact(clientId, pc));
    },
    [persist, repo],
  );

  const removeProjectContact: DataValue["removeProjectContact"] = useCallback(
    (clientId, contactId) => {
      setClients((prev) =>
        prev.map((c) =>
          c.id === clientId
            ? { ...c, contacts: c.contacts.filter((x) => x.id !== contactId) }
            : c,
        ),
      );
      persist(() => repo.removeProjectContact(clientId, contactId));
    },
    [persist, repo],
  );

  const addProjectDoc: DataValue["addProjectDoc"] = useCallback(
    (clientId, name) => {
      const doc = { id: uid(), name: name.trim(), ext: extFromName(name), date: todayLabel() };
      setClients((prev) =>
        prev.map((c) => (c.id === clientId ? { ...c, docs: [...c.docs, doc] } : c)),
      );
      persist(() => repo.addProjectDoc(clientId, doc));
    },
    [persist, repo],
  );

  const removeProjectDoc: DataValue["removeProjectDoc"] = useCallback(
    (clientId, docId) => {
      setClients((prev) =>
        prev.map((c) =>
          c.id === clientId ? { ...c, docs: c.docs.filter((x) => x.id !== docId) } : c,
        ),
      );
      persist(() => repo.removeProjectDoc(clientId, docId));
    },
    [persist, repo],
  );

  const addSuivi: DataValue["addSuivi"] = useCallback(
    (clientId, input) => {
      const suivi: Suivi = {
        id: uid(),
        text: input.text.trim(),
        deadline: input.deadline || null,
        done: false,
      };
      setClients((prev) =>
        prev.map((c) => (c.id === clientId ? { ...c, suivis: [suivi, ...c.suivis] } : c)),
      );
      persist(() => repo.addSuivi(clientId, suivi));
    },
    [persist, repo],
  );

  const toggleSuivi: DataValue["toggleSuivi"] = useCallback(
    (clientId, suiviId) => {
      let nextDone = false;
      setClients((prev) =>
        prev.map((c) => {
          if (c.id !== clientId) return c;
          return {
            ...c,
            suivis: c.suivis.map((s) => {
              if (s.id !== suiviId) return s;
              nextDone = !s.done;
              return { ...s, done: nextDone };
            }),
          };
        }),
      );
      persist(() => repo.updateSuivi(clientId, suiviId, nextDone));
    },
    [persist, repo],
  );

  const removeSuivi: DataValue["removeSuivi"] = useCallback(
    (clientId, suiviId) => {
      setClients((prev) =>
        prev.map((c) =>
          c.id === clientId ? { ...c, suivis: c.suivis.filter((s) => s.id !== suiviId) } : c,
        ),
      );
      persist(() => repo.removeSuivi(clientId, suiviId));
    },
    [persist, repo],
  );

  // Suppression complète (Storage + cascade base, via Edge Function service_role).
  // On attend le succès avant de retirer de l'état : geste destructif, pas d'optimisme.
  const deleteClient: DataValue["deleteClient"] = useCallback(async (id) => {
    await espaceRepo.supprimerClient(id);
    setClients((prev) => prev.filter((c) => c.id !== id));
  }, []);

  // --- Documents ---
  const deleteDoc: DataValue["deleteDoc"] = useCallback(
    (id) => {
      const storagePath = docs.find((d) => d.id === id)?.storagePath;
      setDocs((prev) => prev.filter((d) => d.id !== id));
      persist(() => repo.deleteDoc(id, storagePath));
    },
    [persist, repo, docs],
  );

  /** Import d'un vrai fichier → upload Storage + enregistrement. */
  const importDoc: DataValue["importDoc"] = useCallback(
    async (file, parent, sub, tags) => {
      const id = uid();
      const version = 1;
      const doc: DocItem = {
        id,
        name: file.name,
        ext: extFromName(file.name),
        catParent: parent,
        cat: sub,
        tags,
        size: humanSize(file.size),
        date: todayLong(),
        owner: user?.name ?? "—",
        version,
        storagePath: docStoragePath(id, version, file.name),
      };
      setDocs((prev) => [doc, ...prev]);
      try {
        await repo.createDoc(doc, file);
      } catch (e) {
        console.error(e);
        setDocs((prev) => prev.filter((d) => d.id !== id)); // rollback
        toast.error("L'import du document a échoué.");
        throw e;
      }
    },
    [repo, user],
  );

  /** Nouvelle version : remplace le fichier stocké et incrémente la version. */
  const newDocVersion: DataValue["newDocVersion"] = useCallback(
    async (id, file) => {
      const current = docs.find((d) => d.id === id);
      if (!current) return;
      const version = current.version + 1;
      const updated: DocItem = {
        ...current,
        version,
        date: todayLong(),
        owner: user?.name ?? "—",
        ext: extFromName(file.name),
        size: humanSize(file.size),
        storagePath: docStoragePath(id, version, file.name),
      };
      setDocs((prev) => prev.map((d) => (d.id === id ? updated : d)));
      try {
        await repo.newDocVersion(updated, file);
      } catch (e) {
        console.error(e);
        setDocs((prev) => prev.map((d) => (d.id === id ? current : d))); // rollback
        toast.error("L'ajout de version a échoué.");
        throw e;
      }
    },
    [repo, user, docs],
  );

  /** URL signée d'un document (aperçu en ligne si download=false). */
  const documentUrl: DataValue["documentUrl"] = useCallback(
    async (id, download = true) => {
      const doc = docs.find((d) => d.id === id);
      if (!doc) return null;
      try {
        return await repo.docUrl(doc, download);
      } catch (e) {
        console.error(e);
        toast.error("Lien du document indisponible.");
        return null;
      }
    },
    [repo, docs],
  );

  /** Change la (sous-)catégorie d'un document sans le ré-uploader. */
  const setDocCategory: DataValue["setDocCategory"] = useCallback(
    (id, parent, sub) => {
      setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, catParent: parent, cat: sub } : d)));
      persist(() => repo.setDocCat(id, parent, sub));
    },
    [persist, repo],
  );

  /** Télécharge un document via une URL signée (backend Supabase). */
  const downloadDoc: DataValue["downloadDoc"] = useCallback(
    async (id) => {
      const doc = docs.find((d) => d.id === id);
      if (!doc) return;
      try {
        const url = await repo.docUrl(doc);
        if (!url) {
          toast.info("Fichier non disponible (mode démo).");
          return;
        }
        window.open(url, "_blank", "noopener");
      } catch (e) {
        console.error(e);
        toast.error("Le téléchargement a échoué.");
      }
    },
    [repo, docs],
  );

  // --- Réglages : arborescence documentaire ---
  const addCategory: DataValue["addCategory"] = useCallback(
    (name) => {
      const n = name.trim();
      if (!n) return;
      let added = false;
      setDocTree((prev) => {
        if (prev.some((c) => c.name === n)) return prev;
        added = true;
        return [...prev, { name: n, subs: [] }];
      });
      if (added) persist(() => repo.addCategory(n));
    },
    [persist, repo],
  );

  const removeCategory: DataValue["removeCategory"] = useCallback(
    (name) => {
      setDocTree((prev) => prev.filter((c) => c.name !== name));
      persist(() => repo.removeCategory(name));
    },
    [persist, repo],
  );

  const addSubType: DataValue["addSubType"] = useCallback(
    (parent, name) => {
      const n = name.trim();
      if (!n) return;
      let added = false;
      setDocTree((prev) =>
        prev.map((c) => {
          if (c.name !== parent || c.subs.includes(n)) return c;
          added = true;
          return { ...c, subs: [...c.subs, n] };
        }),
      );
      if (added) persist(() => repo.addSubType(parent, n));
    },
    [persist, repo],
  );

  const removeSubType: DataValue["removeSubType"] = useCallback(
    (parent, name) => {
      setDocTree((prev) =>
        prev.map((c) => (c.name === parent ? { ...c, subs: c.subs.filter((s) => s !== name) } : c)),
      );
      persist(() => repo.removeSubType(parent, name));
    },
    [persist, repo],
  );

  const renameCategory: DataValue["renameCategory"] = useCallback(
    (oldName, newName) => {
      const n = newName.trim();
      if (!n || n === oldName) return;
      if (docTree.some((c) => c.name === n)) {
        toast.error("Une catégorie porte déjà ce nom.");
        return;
      }
      setDocTree((prev) => prev.map((c) => (c.name === oldName ? { ...c, name: n } : c)));
      setDocs((prev) => prev.map((d) => (d.catParent === oldName ? { ...d, catParent: n } : d)));
      persist(() => repo.renameCategory(oldName, n));
    },
    [persist, repo, docTree],
  );

  const renameSubType: DataValue["renameSubType"] = useCallback(
    (parent, oldName, newName) => {
      const n = newName.trim();
      if (!n || n === oldName) return;
      const cat = docTree.find((c) => c.name === parent);
      if (cat?.subs.includes(n)) {
        toast.error("Une sous-catégorie porte déjà ce nom.");
        return;
      }
      setDocTree((prev) =>
        prev.map((c) =>
          c.name === parent ? { ...c, subs: c.subs.map((s) => (s === oldName ? n : s)) } : c,
        ),
      );
      setDocs((prev) =>
        prev.map((d) => (d.catParent === parent && d.cat === oldName ? { ...d, cat: n } : d)),
      );
      persist(() => repo.renameSubType(parent, oldName, n));
    },
    [persist, repo, docTree],
  );

  const moveCategory: DataValue["moveCategory"] = useCallback(
    (name, dir) => {
      let order: string[] = [];
      setDocTree((prev) => {
        const i = prev.findIndex((c) => c.name === name);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= prev.length) return prev;
        const next = [...prev];
        [next[i], next[j]] = [next[j], next[i]];
        order = next.map((c) => c.name);
        return next;
      });
      if (order.length) persist(() => repo.reorderCategories(order));
    },
    [persist, repo],
  );

  const moveSubType: DataValue["moveSubType"] = useCallback(
    (parent, name, dir) => {
      let order: string[] = [];
      setDocTree((prev) =>
        prev.map((c) => {
          if (c.name !== parent) return c;
          const i = c.subs.findIndex((s) => s === name);
          const j = i + dir;
          if (i < 0 || j < 0 || j >= c.subs.length) return c;
          const subs = [...c.subs];
          [subs[i], subs[j]] = [subs[j], subs[i]];
          order = subs;
          return { ...c, subs };
        }),
      );
      if (order.length) persist(() => repo.reorderSubTypes(parent, order));
    },
    [persist, repo],
  );

  // --- Tags standardisés ---
  const setDocTags: DataValue["setDocTags"] = useCallback(
    (id, tags) => {
      setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, tags } : d)));
      persist(() => repo.setDocTags(id, tags));
    },
    [persist, repo],
  );

  const setDocEspaceRequerant: DataValue["setDocEspaceRequerant"] = useCallback(
    (id, on) => {
      setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, espaceRequerant: on } : d)));
      persist(() => repo.setDocEspaceRequerant(id, on));
    },
    [persist, repo],
  );

  const addTag: DataValue["addTag"] = useCallback(
    (name) => {
      const n = name.trim();
      if (!n) return;
      let added = false;
      setDocTagsState((prev) => {
        if (prev.includes(n)) return prev;
        added = true;
        return [...prev, n];
      });
      if (added) persist(() => repo.addTag(n));
    },
    [persist, repo],
  );

  const removeTag: DataValue["removeTag"] = useCallback(
    (name) => {
      setDocTagsState((prev) => prev.filter((t) => t !== name));
      // Retire aussi le tag des documents qui le portaient (état local ; en base,
      // les tags sont des libellés, la liste gérée est indépendante des documents).
      setDocs((prev) => prev.map((d) => (d.tags.includes(name) ? { ...d, tags: d.tags.filter((t) => t !== name) } : d)));
      persist(() => repo.removeTag(name));
    },
    [persist, repo],
  );


  // ── Les pipelines eux-mêmes ─────────────────────────────────────────────

  /** Un pipeline naît avec ses colonnes : un tableau sans colonne n'affiche rien. */
  const createPipeline: DataValue["createPipeline"] = useCallback(
    (p, colonnes) => {
      setPipelines((prev) => [...prev, p]);
      setStages((prev) => [...prev, ...colonnes]);
      persist(() => repo.createPipeline(p, colonnes));
    },
    [persist, repo],
  );

  const updatePipeline: DataValue["updatePipeline"] = useCallback(
    (id, champs) => {
      setPipelines((prev) => prev.map((p) => (p.id === id ? { ...p, ...champs } : p)));
      persist(() => repo.updatePipeline(id, champs));
    },
    [persist, repo],
  );

  /** L'écran a déjà refusé de supprimer un pipeline qui porte des affaires. */
  const deletePipeline: DataValue["deletePipeline"] = useCallback(
    (id) => {
      setPipelines((prev) => prev.filter((p) => p.id !== id));
      setStages((prev) => prev.filter((s) => s.pipelineId !== id));
      persist(() => repo.deletePipeline(id));
    },
    [persist, repo],
  );

  // ── Colonnes du pipeline ────────────────────────────────────────────────
  // L'état applicatif change tout de suite (mutation optimiste), le repository suit.

  const addStage: DataValue["addStage"] = useCallback(
    (label, tone, pipelineId) => {
      const propre = label.trim();
      if (!propre) return;
      setStages((prev) => {
        // L'unicité vaut DANS un tableau : deux pipelines peuvent avoir leur « Signé ».
        if (nomPris(prev, pipelineId, propre)) {
          toast.error("Une colonne porte déjà ce nom dans ce pipeline.");
          return prev;
        }
        const stage: PipelineStage = {
          id: crypto.randomUUID(),
          label: propre,
          position: positionSuivante(prev, pipelineId),
          tone,
          pipelineId,
        };
        persist(() => repo.createStage(stage));
        return [...prev, stage];
      });
    },
    [persist, repo],
  );

  const renameStage: DataValue["renameStage"] = useCallback(
    (id, nouveau) => {
      const propre = nouveau.trim();
      if (!propre) return;
      setStages((prev) => {
        const stage = prev.find((s) => s.id === id);
        if (!stage || stage.label === propre) return prev;
        if (nomPris(prev, stage.pipelineId, propre, id)) {
          toast.error("Une colonne porte déjà ce nom dans ce pipeline.");
          return prev;
        }
        const ancien = stage.label;
        // Les fiches suivent le renommage, sinon elles n'auraient plus de colonne.
        setClients((cs) =>
          cs.map((c) => (c.stage === ancien && c.pipelineId === stage.pipelineId ? { ...c, stage: propre } : c)),
        );
        persist(() => repo.renameStage(id, ancien, propre, stage.pipelineId));
        return prev.map((s) => (s.id === id ? { ...s, label: propre } : s));
      });
    },
    [persist, repo],
  );

  const setStageTone: DataValue["setStageTone"] = useCallback(
    (id, tone) => {
      setStages((prev) => prev.map((s) => (s.id === id ? { ...s, tone } : s)));
      persist(() => repo.setStageTone(id, tone));
    },
    [persist, repo],
  );

  const deleteStage: DataValue["deleteStage"] = useCallback(
    (id, versLabel) => {
      setStages((prev) => {
        const stage = prev.find((s) => s.id === id);
        if (!stage) return prev;
        if (prev.filter((s) => s.pipelineId === stage.pipelineId).length <= 1) {
          toast.error("Un pipeline garde au moins une colonne.");
          return prev;
        }
        setClients((cs) =>
          versLabel
            ? cs.map((c) => (c.stage === stage.label && c.pipelineId === stage.pipelineId ? { ...c, stage: versLabel } : c))
            : cs,
        );
        persist(() => repo.deleteStage(id, stage.label, versLabel, stage.pipelineId));
        return prev.filter((s) => s.id !== id);
      });
    },
    [persist, repo],
  );

  const moveStage: DataValue["moveStage"] = useCallback(
    (id, sens) => {
      setStages((prev) => {
        // Borné au pipeline de la colonne : les autres tableaux gardent leur ordre.
        const r = deplacerColonne(prev, id, sens);
        if (!r) return prev;
        persist(() => repo.reorderStages(r.aEcrire));
        return r.stages;
      });
    },
    [persist, repo],
  );


  // ── Fichier client ──────────────────────────────────────────────────────

  const addAccount: DataValue["addAccount"] = useCallback(
    (saisie) => {
      const propre = saisie.name.trim();
      if (!propre) return Promise.resolve(false);
      const fiche: Account = {
        id: crypto.randomUUID(),
        name: propre,
        signedOn: saisie.signedOn,
        sector: saisie.sector,
        data: saisie.data,
        clientId: saisie.clientId ?? null,
        crm: saisie.crm,
      };
      setAccounts((prev) => [...prev, fiche]);
      return persist(() => repo.createAccount(fiche));
    },
    [persist, repo],
  );

  /**
   * Changer d'étape. Le changement est immédiat — il n'y a rien à enregistrer — mais
   * il se voyait à peine : on le dit. La fiche client suit toute seule (règle plus bas).
   */
  const setClientStage: DataValue["setClientStage"] = useCallback(
    (id, stage) => {
      updateClientFields(id, { stage });
      toast.success(`Étape : ${stage}`);
    },
    [updateClientFields],
  );

  /** Les affaires dont la fiche client est en cours d'écriture, pour ne pas la lancer deux fois. */
  const enCreation = useRef<Set<string>>(new Set());

  /**
   * Signer fait entrer l'affaire au fichier client — une fois, et une seule.
   *
   * La fiche créée est notée sur l'affaire (`ficheClientCreee`). Sans cette marque, on
   * recréait la fiche à chaque chargement : la supprimer ne servait à rien, et trois
   * affaires homonymes en fabriquaient trois d'un coup.
   */
  useEffect(() => {
    const signe = etapeQuiSigne(stages);
    if (!signe || clients.length === 0) return;

    const nom = (t: string) => t.trim().toLowerCase();
    // Les noms déjà pris — par une fiche existante, ou par une affaire traitée juste avant
    // dans cette même passe : deux affaires du même nom ne font pas deux fiches.
    const pris = new Set(accounts.map((a) => nom(a.name)));

    for (const c of clients) {
      if (c.stage !== signe || c.ficheClientCreee) continue;
      if (accounts.some((a) => a.clientId === c.id) || pris.has(nom(c.company))) {
        // Rien à créer, mais l'affaire est en règle : on la marque pour ne plus y revenir.
        updateClientFields(c.id, { ficheClientCreee: true });
        continue;
      }
      // Le verrou tient le temps de l'écriture : cet effet repasse à chaque rendu, et
      // sans lui la même affaire partirait en création plusieurs fois de suite.
      if (enCreation.current.has(c.id)) continue;
      enCreation.current.add(c.id);
      pris.add(nom(c.company));

      const affaire = c;
      void repo
        .secteurDuProspect(affaire.id)
        .catch(() => null)
        .then((secteur) =>
          addAccount({
            name: affaire.company,
            signedOn: new Date().toISOString().slice(0, 10),
            sector: secteur,
            data: {},
            clientId: affaire.id,
            // Le client signé reste dans le CRM de son affaire (Olivier, 09/11).
            crm: affaire.crm,
          }),
        )
        .then((ecrite) => {
          // On ne marque QU'APRÈS l'écriture. Marquer avant, c'était perdre la fiche
          // pour de bon au moindre incident : l'affaire se disait traitée, le fichier
          // client restait vide, et plus rien ne repassait dessus.
          if (ecrite) updateClientFields(affaire.id, { ficheClientCreee: true });
          else toast.error(`La fiche client de ${affaire.company} n’a pas pu être créée. Elle sera retentée.`);
        })
        .finally(() => enCreation.current.delete(affaire.id));
    }
  }, [accounts, addAccount, clients, repo, stages, updateClientFields]);

  const addManyAccounts: DataValue["addManyAccounts"] = useCallback(
    (fiches) => {
      const nouvelles: Account[] = fiches
        .filter((f) => f.name.trim())
        .map((f) => ({ id: crypto.randomUUID(), name: f.name.trim(), signedOn: f.signedOn, sector: f.sector, data: f.data, clientId: null }));
      if (!nouvelles.length) return;
      setAccounts((prev) => [...prev, ...nouvelles]);
      persist(async () => {
        for (const f of nouvelles) await repo.createAccount(f);
      });
    },
    [persist, repo],
  );

  const setAccountCell: DataValue["setAccountCell"] = useCallback(
    (id, key, value) => {
      setAccounts((prev) => {
        const fiche = prev.find((a) => a.id === id);
        if (!fiche) return prev;
        // Les trois colonnes du socle ont leur champ ; les autres vivent dans `data`.
        const maj: Account =
          key === "etablissement"
            ? { ...fiche, name: value }
            : key === "date_client"
              ? { ...fiche, signedOn: value || null }
              : key === "secteur"
                ? { ...fiche, sector: value || null }
                : { ...fiche, data: { ...fiche.data, [key]: value } };
        persist(() => repo.updateAccount(maj));
        return prev.map((a) => (a.id === id ? maj : a));
      });
    },
    [persist, repo],
  );

  const saveAccount: DataValue["saveAccount"] = useCallback(
    (id, valeurs) => {
      const propre = valeurs.name.trim();
      if (!propre) return;
      setAccounts((prev) => {
        const fiche = prev.find((a) => a.id === id);
        if (!fiche) return prev;
        const maj: Account = { ...fiche, name: propre, signedOn: valeurs.signedOn, sector: valeurs.sector, data: valeurs.data };
        persist(() => repo.updateAccount(maj));
        return prev.map((a) => (a.id === id ? maj : a));
      });
    },
    [persist, repo],
  );

  const deleteAccount: DataValue["deleteAccount"] = useCallback(
    (id) => {
      setAccounts((prev) => prev.filter((a) => a.id !== id));
      persist(() => repo.deleteAccount(id));
    },
    [persist, repo],
  );

  /**
   * Crée d'un coup les colonnes manquantes et rend, pour chaque libellé demandé, la clé
   * où ranger la valeur. Sert à l'import : un fichier peut apporter ses propres colonnes.
   */
  const addFields: DataValue["addFields"] = useCallback(
    (demandes) => {
      const cles = new Map<string, string>();
      setAccountFields((prev) => {
        const champs = [...prev];
        for (const d of demandes) {
          const propre = d.label.trim();
          if (!propre) continue;
          const connue = champs.find((f) => f.label.toLowerCase() === propre.toLowerCase());
          if (connue) {
            cles.set(d.label, connue.key);
            continue;
          }
          const base =
            propre.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") ||
            "colonne";
          let key = base;
          let n = 2;
          while (champs.some((f) => f.key === key)) key = `${base}_${n++}`;
          const champ: AccountField = {
            id: crypto.randomUUID(),
            key,
            label: propre,
            type: d.type,
            position: (champs.at(-1)?.position ?? 0) + 1,
            protege: false,
          };
          champs.push(champ);
          cles.set(d.label, key);
          persist(() => repo.createField(champ));
        }
        return champs;
      });
      return cles;
    },
    [persist, repo],
  );

  const addField: DataValue["addField"] = useCallback(
    (label, type) => {
      const propre = label.trim();
      if (!propre) return;
      setAccountFields((prev) => {
        if (prev.some((f) => f.label.toLowerCase() === propre.toLowerCase())) {
          toast.error("Une colonne porte déjà ce nom.");
          return prev;
        }
        // Clé technique dérivée du nom : stable même si la colonne est renommée ensuite.
        const base = propre.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "colonne";
        let key = base;
        let n = 2;
        while (prev.some((f) => f.key === key)) key = `${base}_${n++}`;
        const champ: AccountField = { id: crypto.randomUUID(), key, label: propre, type, position: (prev.at(-1)?.position ?? 0) + 1, protege: false };
        persist(() => repo.createField(champ));
        return [...prev, champ];
      });
    },
    [persist, repo],
  );

  const renameField: DataValue["renameField"] = useCallback(
    (id, label) => {
      const propre = label.trim();
      if (!propre) return;
      setAccountFields((prev) => {
        if (prev.some((f) => f.id !== id && f.label.toLowerCase() === propre.toLowerCase())) {
          toast.error("Une colonne porte déjà ce nom.");
          return prev;
        }
        persist(() => repo.renameField(id, propre));
        return prev.map((f) => (f.id === id ? { ...f, label: propre } : f));
      });
    },
    [persist, repo],
  );

  const moveField: DataValue["moveField"] = useCallback(
    (id, sens) => {
      setAccountFields((prev) => {
        const i = prev.findIndex((f) => f.id === id);
        const j = i + sens;
        if (i < 0 || j < 0 || j >= prev.length) return prev;
        const suite = [...prev];
        [suite[i], suite[j]] = [suite[j], suite[i]];
        const ordonne = suite.map((f, k) => ({ ...f, position: k + 1 }));
        persist(() => repo.moveField(ordonne.map((f) => ({ id: f.id, position: f.position }))));
        return ordonne;
      });
    },
    [persist, repo],
  );

  const deleteField: DataValue["deleteField"] = useCallback(
    (id) => {
      setAccountFields((prev) => {
        const champ = prev.find((f) => f.id === id);
        if (!champ || champ.protege) return prev;
        // Les valeurs de la colonne disparaissent avec elle, sinon elles resteraient invisibles.
        setAccounts((as) =>
          as.map((a) => {
            if (!(champ.key in a.data)) return a;
            const data = { ...a.data };
            delete data[champ.key];
            return { ...a, data };
          }),
        );
        persist(() => repo.deleteField(id, champ.key));
        return prev.filter((f) => f.id !== id);
      });
    },
    [persist, repo],
  );

  const value = useMemo<DataValue>(
    () => ({
      loading,
      contacts,
      clients,
      docs,
      docTree,
      docTags,
      activity,
      getClient,
      addContact,
      updateContact,
      deleteContact,
      setContactGeo,
      addClient,
      updateClientFields,
      stages, addStage, renameStage, setStageTone, deleteStage, moveStage,
      pipelines, createPipeline, updatePipeline, deletePipeline,
      accounts, accountFields, addAccount, addManyAccounts, setAccountCell, saveAccount, deleteAccount, setClientStage, addFields,
      rafraichir: reload,
      addField, renameField, moveField, deleteField,
      deleteClient,
      addProjectContact,
      removeProjectContact,
      addProjectDoc,
      removeProjectDoc,
      addSuivi,
      toggleSuivi,
      removeSuivi,
      importDoc,
      newDocVersion,
      downloadDoc,
      documentUrl,
      setDocCategory,
      deleteDoc,
      addCategory,
      removeCategory,
      addSubType,
      removeSubType,
      renameCategory,
      renameSubType,
      moveCategory,
      moveSubType,
      setDocTags,
      setDocEspaceRequerant,
      addTag,
      removeTag,
    }),
    [
      loading, contacts, clients, docs, docTree, docTags, activity, getClient,
      addContact, updateContact, deleteContact, setContactGeo, addClient, updateClientFields, deleteClient,
      stages, addStage, renameStage, setStageTone, deleteStage, moveStage,
      pipelines, createPipeline, updatePipeline, deletePipeline,
      accounts, accountFields, addAccount, addManyAccounts, setAccountCell, saveAccount, deleteAccount, setClientStage, addFields,
      reload,
      addField, renameField, moveField, deleteField,
      addProjectContact, removeProjectContact, addProjectDoc, removeProjectDoc,
      addSuivi, toggleSuivi, removeSuivi, importDoc, newDocVersion, downloadDoc, documentUrl,
      setDocCategory, deleteDoc, addCategory, removeCategory, addSubType, removeSubType,
      renameCategory, renameSubType, moveCategory, moveSubType,
      setDocTags, setDocEspaceRequerant, addTag, removeTag,
    ],
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useAdminData(): DataValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useAdminData doit être utilisé dans <AdminDataProvider>");
  return ctx;
}

/** Stages utilisés par le pipeline (réexport pratique). */
export const CRM_STAGES: Stage[] = ["Nouveau", "Qualifié", "Proposition", "Signé"];
