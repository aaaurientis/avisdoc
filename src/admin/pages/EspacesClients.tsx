// Menu Clients › Espaces clients : les espaces client.avisdoc.fr de chaque client
// (utilisateurs, connexions, documents), et la fiche de gestion d'un espace.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Check, ExternalLink, Pencil, Plus, Search, Send, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Badge, Card, Modal, PageHeader } from "../components/ui";
import { confirmer } from "../components/Confirmation";
import { espaceRepo } from "../espace/espaceRepo";
import { frDate } from "../lib/format";
import { cn } from "@/lib/utils";
import {
  BoutonInviterTous, BoutonRegenerer, EspaceDocuments, EspaceIdentite, EspaceMessages, EspaceUtilisateurs,
  etatUtilisateur, useEspaceClient,
} from "../espace/EspaceClientCard";
import {
  BarreListe, BTN_DANGER, BTN_PRINCIPAL, BTN_SECONDAIRE, CHAMP, Erreur, EtatListe, LISTE_TABLE, LISTE_TD, LISTE_TH, LISTE_TR, LISTE_TR_TETE, Recherche, Vues, Chargement, DeuxColonnes, EnTeteFiche, Info, LienRetour, ListeInfos,
  Parcours, ProchaineAction, Section, initialesDe, type Etape, type Prochaine,
} from "../components/gabarit";
import { CLIENT_APP_URL, espacesRepo, type ClientExistant, type EspaceResume, type EtatEspace } from "../espace/espacesRepo";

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

/** Message lisible d'une erreur (les erreurs Supabase ne sont pas des Error). */
const messageDe = (e: unknown, defaut: string) =>
  (e as { message?: string } | null)?.message || defaut;

const BOUTON_PRINCIPAL =
  "inline-flex h-10 items-center gap-1.5 rounded-full bg-avisdoc-teal px-4 text-[13px] font-bold text-white transition-[filter] hover:brightness-95 disabled:opacity-50";
const BOUTON_SITE =
  "inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-[13px] font-semibold text-avisdoc-ink transition-colors hover:border-avisdoc-teal";

export default function EspacesClients() {
  const [items, setItems] = useState<EspaceResume[]>([]);
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [vue, setVue] = useState<Vue>("tous");
  const [q, setQ] = useState("");
  const [creation, setCreation] = useState(false);
  const [nom, setNom] = useState("");
  const [busy, setBusy] = useState(false);
  const [existants, setExistants] = useState<ClientExistant[] | null>(null);
  const [choix, setChoix] = useState<string | null>(null);

  const ouvrirCreation = () => {
    setNom("");
    setChoix(null);
    setCreation(true);
    if (!existants) {
      espacesRepo.clientsExistants()
        .then(setExistants)
        .catch((e) => { setExistants([]); toast.error(messageDe(e, "Liste des clients indisponible.")); });
    }
  };
  // Un client Qonto a déjà un espace si un espace lui est rattaché, ou porte son nom.
  const aDejaUnEspace = (c: ClientExistant) =>
    items.some((e) => e.qontoClientId === c.id || e.company.trim().toLowerCase() === c.nom.trim().toLowerCase());
  const navigate = useNavigate();

  const creer = async () => {
    const client = existants?.find((c) => c.id === choix);
    if (!client) return;
    setBusy(true);
    try {
      const id = await espacesRepo.creer(client.nom, client.id);
      toast.success("Espace créé : ajoutez le logo, le domaine et les utilisateurs.");
      navigate(`/espace-clients/${id}`);
    } catch (e) {
      toast.error(messageDe(e, "Création impossible."));
    } finally {
      setBusy(false);
    }
  };

  const charger = () =>
    espacesRepo.liste()
      .then(setItems)
      .catch((e) => setErreur(messageDe(e, "Lecture impossible.")))
      .finally(() => setLoading(false));
  useEffect(() => { void charger(); }, []);

  const anciens = items.filter((i) => !i.independant);
  const retirerAnciens = async () => {
    const ok = await confirmer({
      titre: `Supprimer ${anciens.length} ancien${anciens.length > 1 ? "s" : ""} espace${anciens.length > 1 ? "s" : ""} venu${anciens.length > 1 ? "s" : ""} du CRM ?`,
      message: `${anciens.map((a) => a.company || "Sans nom").join(", ")}. Les utilisateurs perdent leur accès à client.avisdoc.fr ; domaines, logo et documents générés sont effacés. Les affaires restent dans le CRM.`,
      action: "Supprimer",
      definitif: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      for (const a of anciens) await espacesRepo.retirer(a.id);
      toast.success("Anciens espaces supprimés.");
      await charger();
    } catch (e) {
      toast.error(messageDe(e, "Suppression impossible."));
      await charger();
    } finally {
      setBusy(false);
    }
  };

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
          <div className="flex flex-wrap gap-2">
            {anciens.length > 0 && (
              <button type="button" disabled={busy} onClick={() => void retirerAnciens()} className={BTN_DANGER}>
                <Trash2 className="size-4" /> Supprimer les anciens espaces CRM ({anciens.length})
              </button>
            )}
            <a href={CLIENT_APP_URL} target="_blank" rel="noopener noreferrer" className={BOUTON_SITE}>
              <ExternalLink className="size-4" /> Ouvrir client.avisdoc.fr
            </a>
            <button type="button" onClick={ouvrirCreation} className={BOUTON_PRINCIPAL}>
              <Plus className="size-4" /> Créer un espace
            </button>
          </div>
        }
      />

      <BarreListe>
        <Vues<Vue> vues={VUES.map((v) => ({ ...v, n: compte(v.key) }))} active={vue} onChange={setVue} />
        <Recherche value={q} onChange={setQ} label="Rechercher un client" placeholder="Rechercher un client, un domaine…" />
      </BarreListe>

      {erreur && <Erreur className="mb-4">{erreur}</Erreur>}

      <Card className="overflow-x-auto">
        <table className={cn(LISTE_TABLE, "min-w-[760px] text-[13px]")}>
          <thead>
            <tr className={LISTE_TR_TETE}>
              <th scope="col" className={cn(LISTE_TH, "w-[26%]")}>Client</th>
              <th scope="col" className={LISTE_TH}>Espace</th>
              <th scope="col" className={LISTE_TH}>Utilisateurs</th>
              <th scope="col" className={LISTE_TH}>Domaines</th>
              <th scope="col" className={LISTE_TH}>Documents</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className={LISTE_TR}>
                <td className={LISTE_TD}>
                  <Link to={`/espace-clients/${c.id}`} className="block font-semibold text-avisdoc-ink hover:text-avisdoc-teal hover:underline">
                    {c.company || "Sans nom"}
                  </Link>
                  <span className="text-[12px] text-muted-foreground">
                    {c.independant ? "Espace indépendant" : "Venu du CRM"}{!c.logo && " · sans logo"}
                  </span>
                </td>
                <td className={LISTE_TD}><Badge className={ETAT[c.etat].cls}>{ETAT[c.etat].label}</Badge></td>
                <td className={LISTE_TD}>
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
                <td className={cn(LISTE_TD, "text-muted-foreground")}>{c.domaines.join(", ") || "—"}</td>
                <td className={cn(LISTE_TD, "text-muted-foreground")}>{c.documents || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && rows.length === 0 && (
          <EtatListe>
            {items.length === 0
              ? "Aucun espace client. Créez-en un avec « Créer un espace »."
              : "Aucun client dans cette vue."}
          </EtatListe>
        )}
        {loading && <EtatListe>Chargement…</EtatListe>}
      </Card>

      {creation && (
        <Modal onClose={() => setCreation(false)} width={560}>
          <h2 className="mb-4 font-display text-xl font-semibold text-avisdoc-ink">Créer un espace client</h2>
          <form
            onSubmit={(e) => { e.preventDefault(); void creer(); }}
            className="flex flex-col gap-4"
          >
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-avisdoc-ink">
              Client
              <span className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  autoFocus
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                  placeholder="Rechercher un client (Facturation)…"
                  className="w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-3.5 text-[14px] font-normal outline-none focus:border-avisdoc-teal"
                />
              </span>
            </label>
            <div role="listbox" aria-label="Clients existants" className="-mt-2 max-h-72 overflow-y-auto rounded-xl border border-border">
              {existants === null ? (
                <p className="px-4 py-6 text-center text-[13px] text-muted-foreground">Chargement des clients…</p>
              ) : (() => {
                const t = nom.trim().toLowerCase();
                const liste = existants.filter((c) => !t || c.nom.toLowerCase().includes(t));
                if (liste.length === 0) {
                  return <p className="px-4 py-6 text-center text-[13px] text-muted-foreground">Aucun client trouvé dans Finance › Facturation (Qonto).</p>;
                }
                return liste.map((c) => {
                  const deja = aDejaUnEspace(c);
                  const choisi = choix === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="option"
                      aria-selected={choisi}
                      disabled={deja}
                      onClick={() => setChoix(c.id)}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5 text-left text-[13.5px] last:border-b-0",
                        choisi ? "bg-avisdoc-teal-soft font-semibold text-avisdoc-ink" : "hover:bg-muted",
                        deja && "cursor-not-allowed opacity-50 hover:bg-transparent",
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate">{c.nom}</span>
                        {c.detail && <span className="block truncate text-[12px] font-normal text-muted-foreground">{c.detail}</span>}
                      </span>
                      {deja ? (
                        <span className="shrink-0 text-[11.5px] text-muted-foreground">Espace existant</span>
                      ) : choisi ? (
                        <Check className="size-4 shrink-0 text-avisdoc-teal" />
                      ) : null}
                    </button>
                  );
                });
              })()}
            </div>
            <p className="text-[12.5px] text-muted-foreground">
              L'espace est indépendant du CRM. Vous ajouterez ensuite le logo, le domaine e-mail et les utilisateurs à inviter.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreation(false)} className={BOUTON_SITE}>Annuler</button>
              <button type="submit" disabled={busy || !choix} className={BOUTON_PRINCIPAL}>
                {busy ? "Création…" : "Créer l'espace"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

/** Fiche de gestion d'un espace client : logo, domaines, utilisateurs, documents. */
export function EspaceClientFiche() {
  const { id } = useParams<{ id: string }>();
  const [client, setClient] = useState<{ id: string; company: string; stage: string; crm: string } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    espacesRepo.client(id).then(setClient).finally(() => setLoading(false));
  }, [id]);

  if (loading) return <Chargement />;
  if (!client) {
    return (
      <Chargement>
        Client introuvable. <Link to="/espace-clients" className="text-avisdoc-teal hover:underline">← Espaces clients</Link>
      </Chargement>
    );
  }
  return <FicheEspace client={client} onRenomme={(company) => setClient({ ...client, company })} />;
}

function FicheEspace({ client, onRenomme }: {
  client: { id: string; company: string; stage: string; crm: string };
  onRenomme: (company: string) => void;
}) {
  const e = useEspaceClient(client.id);
  const [edition, setEdition] = useState<string | null>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const renommer = async () => {
    if (!edition?.trim()) return;
    try {
      await espacesRepo.renommer(client.id, edition);
      onRenomme(edition.trim());
      setEdition(null);
    } catch (err) {
      toast.error(messageDe(err, "Renommage impossible."));
    }
  };

  const supprimer = async () => {
    const ok = await confirmer({
      titre: `Supprimer l'espace de ${client.company} ?`,
      message: "Les utilisateurs perdent leur accès à client.avisdoc.fr ; le logo et les documents générés sont effacés. C'est définitif.",
      action: "Supprimer l'espace",
      definitif: true,
    });
    if (!ok) return;
    try {
      await espaceRepo.supprimerClient(client.id);
      toast.success("Espace supprimé.");
      navigate("/espace-clients");
    } catch (err) {
      toast.error(messageDe(err, "Suppression impossible."));
    }
  };

  const retirer = async () => {
    const ok = await confirmer({
      titre: `Supprimer l'espace de ${client.company} ?`,
      message: "Les utilisateurs perdent leur accès à client.avisdoc.fr ; domaines, logo et documents générés sont effacés. L'affaire reste dans le CRM.",
      action: "Supprimer l'espace",
      definitif: true,
    });
    if (!ok) return;
    try {
      await espacesRepo.retirer(client.id);
      toast.success("Espace supprimé.");
      navigate("/espace-clients");
    } catch (err) {
      toast.error(messageDe(err, "Suppression impossible."));
    }
  };

  const focus = (champ: string) => {
    const el = document.getElementById(`${champ}-${client.id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.focus();
  };

  // ── Parcours : Logo → Domaine → Utilisateurs → Liens envoyés → Connexion ─────────
  const etats = e.users.map(etatUtilisateur);
  const connectes = etats.filter((x) => x === "connecte").length;
  const invites = etats.filter((x) => x !== "attente").length;
  const etapes: Etape[] = [
    { nom: "Logo", fait: !!e.info?.logo_path, detail: e.info?.logo_path ? "enregistré" : "manquant" },
    { nom: "Domaine", fait: e.domaines.length > 0, detail: e.domaines.length ? `@${e.domaines[0].domaine}${e.domaines.length > 1 ? ` +${e.domaines.length - 1}` : ""}` : "aucun" },
    { nom: "Utilisateurs", fait: e.users.length > 0, detail: `${e.users.length} déclaré${e.users.length > 1 ? "s" : ""}` },
    { nom: "Liens envoyés", fait: e.users.length > 0 && invites === e.users.length, detail: e.users.length ? `${invites}/${e.users.length}` : "" },
    { nom: "Connexion", fait: connectes > 0, detail: connectes ? `${connectes} connecté${connectes > 1 ? "s" : ""}` : "jamais" },
  ];
  const etat: EtatEspace = connectes > 0 ? "actif" : invites > 0 ? "invite" : "a_configurer";

  let prochaine: Prochaine | null = null;
  if (!e.charge) prochaine = null;
  else if (!e.info?.logo_path) {
    prochaine = {
      titre: "Ajouter le logo du client",
      detail: "Il est apposé sur les documents de l'espace qui l'admettent.",
      bouton: { label: "Téléverser le logo", onClick: () => logoRef.current?.click(), disabled: e.busy, icone: <Upload className="size-4" /> },
    };
  } else if (e.domaines.length === 0) {
    prochaine = {
      titre: "Déclarer le domaine e-mail du client",
      detail: "Seules les adresses de ces domaines peuvent se connecter à l'espace.",
      bouton: { label: "Ajouter un domaine", onClick: () => focus("nouveau-domaine") },
    };
  } else if (e.users.length === 0) {
    prochaine = {
      titre: "Déclarer les utilisateurs de l'espace",
      detail: `Une adresse en @${e.domaines[0].domaine} par personne qui doit accéder à client.avisdoc.fr.`,
      bouton: { label: "Déclarer un utilisateur", onClick: () => focus("nouvel-utilisateur") },
    };
  } else if (invites < e.users.length) {
    const n = e.users.length - invites;
    prochaine = {
      titre: `Envoyer le lien de connexion à ${n} utilisateur${n > 1 ? "s" : ""}`,
      detail: "Ils le reçoivent par e-mail et se connectent sans mot de passe.",
      bouton: { label: "Envoyer les liens", onClick: () => void e.inviter(), disabled: e.busy, icone: <Send className="size-4" /> },
    };
  } else if (connectes === 0) {
    prochaine = {
      titre: "En attente de la première connexion",
      detail: "Les liens ont été envoyés ; personne ne s'est encore connecté.",
      bouton: { label: "Renvoyer les liens", onClick: () => void e.inviter(), disabled: e.busy, icone: <Send className="size-4" /> },
    };
  }

  const titre = edition === null ? (
    <div className="flex items-center gap-1.5">
      <h1 className="font-display text-2xl font-semibold text-avisdoc-ink">{client.company}</h1>
      <button type="button" onClick={() => setEdition(client.company)} aria-label="Renommer l'espace" title="Renommer" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-avisdoc-ink">
        <Pencil className="size-4" />
      </button>
    </div>
  ) : (
    <form onSubmit={(ev) => { ev.preventDefault(); void renommer(); }} className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="nom-espace">Nom du client</label>
      <input id="nom-espace" autoFocus value={edition} onChange={(ev) => setEdition(ev.target.value)} className={cn(CHAMP, "text-[15px]")} />
      <button type="submit" className={BTN_PRINCIPAL}>Enregistrer</button>
      <button type="button" onClick={() => setEdition(null)} className={BTN_SECONDAIRE}>Annuler</button>
    </form>
  );

  return (
    <div className="flex flex-col gap-5">
      <LienRetour to="/espace-clients">Espaces clients</LienRetour>

      <EnTeteFiche
        initiales={initialesDe(client.company)}
        titre={titre}
        badges={edition === null && <Badge className={ETAT[etat].cls}>{ETAT[etat].label}</Badge>}
        sousTitre={[
          "client.avisdoc.fr",
          `${e.users.length} utilisateur${e.users.length > 1 ? "s" : ""}`,
          client.crm === "espace" ? "" : "créé depuis une affaire du CRM",
        ].filter(Boolean).join(" · ")}
        actions={
          <a href={CLIENT_APP_URL} target="_blank" rel="noopener noreferrer" className={BTN_SECONDAIRE}>
            <ExternalLink className="size-3.5" /> client.avisdoc.fr
          </a>
        }
        menu={[
          { label: "Renommer", onClick: () => setEdition(client.company), icone: <Pencil className="size-3.5" /> },
          { label: "Supprimer l'espace", onClick: () => void (client.crm === "espace" ? supprimer() : retirer()), danger: true, icone: <Trash2 className="size-3.5" /> },
        ]}
      >
        <Parcours label="Mise en place de l'espace" etapes={etapes} />
      </EnTeteFiche>
      <input ref={logoRef} type="file" accept="image/png,image/svg+xml" className="hidden"
             onChange={(ev) => ev.target.files?.[0] && void e.onLogo(ev.target.files[0])} />

      {prochaine && <ProchaineAction {...prochaine} />}
      {(e.msg || e.err) && <EspaceMessages e={e} />}

      <DeuxColonnes
        principale={<>
          <Section titre="Utilisateurs" action={<BoutonInviterTous e={e} className="h-8" />}>
            <EspaceUtilisateurs e={e} />
          </Section>
          <Section titre={`Documents générés (${e.docs.length})`} action={<BoutonRegenerer e={e} />}>
            <EspaceDocuments e={e} />
          </Section>
        </>}
        laterale={<>
          <Section titre="Identité de l'espace">
            <EspaceIdentite e={e} />
          </Section>
          <Section titre="Informations">
            <ListeInfos>
              <Info k="Étape CRM" v={e.info?.stage ?? client.stage} />
              <Info k="Espace créé le" v={e.info?.espace_cree_le ? frDate(e.info.espace_cree_le.slice(0, 10)) : ""} />
              <Info k="Origine" v={client.crm === "espace" ? "Créé depuis Espaces clients" : "Affaire du CRM"} />
              <Info k="Domaines" v={e.domaines.map((d) => `@${d.domaine}`).join(", ")} />
            </ListeInfos>
          </Section>
        </>}
      />
    </div>
  );
}
