// Espace client (client.avisdoc.fr) : logo, domaines, utilisateurs + invitations,
// documents générés. Les données passent par `useEspaceClient` ; chaque bloc est une
// section réutilisable. La fiche espace client les pose en cartes séparées (gabarit) ;
// la fiche projet et la fiche client les gardent groupées (`EspaceClientCard`).
import { useCallback, useEffect, useRef, useState, type ElementType, type ReactNode } from "react";
import { ExternalLink, RefreshCw, Send, Upload, X } from "lucide-react";
import { Card, SectionLabel } from "../components/ui";
import { BTN_LIGNE, BTN_SECONDAIRE, BTN_SOMBRE, CHAMP, ListeBordee, TEINTE, Vide } from "../components/gabarit";
import { Badge } from "../components/ui";
import { cn } from "@/lib/utils";
import {
  espaceRepo, type Domaine, type EspaceInfo, type EspaceUser,
  type GeneratedDoc, type GenJob,
} from "./espaceRepo";

const domaineDe = (email: string) => email.split("@")[1]?.toLowerCase() ?? "";

export type EtatUtilisateur = "connecte" | "invite" | "attente";
export const etatUtilisateur = (u: EspaceUser): EtatUtilisateur =>
  u.premiere_connexion_le ? "connecte" : u.auth_user_id ? "invite" : "attente";
const ETAT_UTILISATEUR: Record<EtatUtilisateur, { label: string; cls: string }> = {
  connecte: { label: "Connecté", cls: TEINTE.ok },
  invite: { label: "Lien envoyé", cls: TEINTE.info },
  attente: { label: "À inviter", cls: TEINTE.neutre },
};

/** Données et actions d'un espace client. */
export function useEspaceClient(clientId: string) {
  const [info, setInfo] = useState<EspaceInfo | null>(null);
  const [domaines, setDomaines] = useState<Domaine[]>([]);
  const [users, setUsers] = useState<EspaceUser[]>([]);
  const [docs, setDocs] = useState<GeneratedDoc[]>([]);
  const [jobs, setJobs] = useState<GenJob[]>([]);
  const [charge, setCharge] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const recharger = useCallback(async () => {
    setErr(null);
    try {
      const [i, d, u, dc, j] = await Promise.all([
        espaceRepo.info(clientId), espaceRepo.domaines(clientId),
        espaceRepo.users(clientId), espaceRepo.docs(clientId), espaceRepo.jobs(clientId),
      ]);
      setInfo(i); setDomaines(d); setUsers(u); setDocs(dc); setJobs(j);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setCharge(true); }
  }, [clientId]);
  useEffect(() => { void recharger(); }, [recharger]);

  const signe = info?.stage === "Signé";

  // Aperçu du logo ; l'empreinte change à chaque remplacement → nouveau lien.
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!info?.logo_path) { setLogoUrl(null); return; }
    let actif = true;
    void espaceRepo.logoUrl(info.logo_path).then((u) => { if (actif) setLogoUrl(u); });
    return () => { actif = false; };
  }, [info?.logo_path, info?.logo_sha256]);

  async function agir(fn: () => Promise<void>, ok?: string) {
    setBusy(true); setErr(null); setMsg(null);
    try { await fn(); if (ok) setMsg(ok); await recharger(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return {
    clientId, info, logoUrl, domaines, users, docs, jobs, charge, msg, err, busy, signe,
    setErr, agir, recharger,
    async onLogo(f: File) {
      // Contrôles côté admin (le service revalide) : format + poids raisonnable.
      if (!/\.(png|svg)$/i.test(f.name)) { setErr("Logo : PNG ou SVG à fond transparent."); return; }
      await agir(() => espaceRepo.uploadLogo(clientId, f),
        signe ? "Logo enregistré — régénération déclenchée." : "Logo enregistré.");
    },
    async ouvrir(d: GeneratedDoc) {
      const url = await espaceRepo.docUrl(d);
      if (url) window.open(url, "_blank", "noopener");
    },
    async inviter() {
      await agir(async () => {
        const r = await espaceRepo.inviter(clientId);
        if (r.erreurs.length) setErr(r.erreurs.join(" ; "));
        if (r.invites) setMsg(`Liens envoyés : ${r.invites}.`);
        else if (!r.erreurs.length) setMsg("Aucun utilisateur déclaré à qui envoyer un lien.");
      });
    },
    async renvoyer(u: EspaceUser) {
      await agir(async () => {
        const r = await espaceRepo.inviter(clientId, u.id);
        if (r.erreurs.length) setErr(r.erreurs.join(" ; "));
        else if (r.invites) setMsg(`Lien renvoyé à ${u.email}.`);
      });
    },
    async regenerer() {
      await agir(() => espaceRepo.regenerer(clientId),
        "Régénération lancée — les documents se mettront à jour dans un instant.");
    },
  };
}
export type EspaceClient = ReturnType<typeof useEspaceClient>;

/** Messages de succès / d'erreur de la dernière action. */
export function EspaceMessages({ e }: { e: EspaceClient }) {
  return (
    <>
      {e.msg && <p className="rounded-xl border border-avisdoc-teal/30 bg-avisdoc-teal/10 px-3.5 py-2 text-[13px]">{e.msg}</p>}
      {e.err && <p className="rounded-xl border border-orange-400/40 bg-orange-50 px-3.5 py-2 text-[13px] text-orange-700">{e.err}</p>}
    </>
  );
}

function SousTitre({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <p className="text-[13px] font-semibold text-avisdoc-ink">{children}</p>
      {action}
    </div>
  );
}

/** Utilisateurs déclarés, état de leur accès, invitations. */
export function EspaceUtilisateurs({ e }: { e: EspaceClient }) {
  const [nouveau, setNouveau] = useState("");
  const domSet = new Set(e.domaines.map((d) => d.domaine));
  const declarer = () => {
    if (!domSet.has(domaineDe(nouveau))) { e.setErr("Cette adresse n'appartient à aucun domaine déclaré."); return; }
    void e.agir(() => espaceRepo.addUser(e.clientId, nouveau)).then(() => setNouveau(""));
  };
  return (
    <div className="flex flex-col gap-3">
      {e.users.length === 0 ? (
        <Vide>Aucun utilisateur déclaré.</Vide>
      ) : (
        <ListeBordee>
          {e.users.map((u) => {
            const et = ETAT_UTILISATEUR[etatUtilisateur(u)];
            return (
              <div key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-[13px]">
                <span className="min-w-0 flex-1 truncate font-medium text-avisdoc-ink">{u.email}</span>
                <Badge className={et.cls}>{et.label}</Badge>
                <span className="flex shrink-0 items-center gap-1.5">
                  <button type="button" className={BTN_LIGNE} disabled={e.busy} onClick={() => void e.renvoyer(u)}>
                    <Send className="size-3" /> {u.auth_user_id ? "Renvoyer le lien" : "Inviter"}
                  </button>
                  <button
                    type="button"
                    className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-avisdoc-coral"
                    disabled={e.busy}
                    onClick={() => void e.agir(() => espaceRepo.removeUser(u.id))}
                    aria-label={`Retirer ${u.email}`}
                    title="Retirer"
                  >
                    <X className="size-3.5" />
                  </button>
                </span>
              </div>
            );
          })}
        </ListeBordee>
      )}
      <form onSubmit={(ev) => { ev.preventDefault(); declarer(); }} className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={`nouvel-utilisateur-${e.clientId}`}>Adresse e-mail</label>
        <input id={`nouvel-utilisateur-${e.clientId}`} className={cn(CHAMP, "min-w-0 flex-1")} placeholder="prenom@acme.fr" value={nouveau} onChange={(ev) => setNouveau(ev.target.value)} />
        <button type="submit" className={BTN_SECONDAIRE} disabled={e.busy || !nouveau.trim()}>Déclarer</button>
      </form>
      {!e.signe && <p className="text-[12px] text-muted-foreground">L'espace s'ouvre au passage à « Signé », mais vous pouvez envoyer un lien dès maintenant.</p>}
    </div>
  );
}

/** Logo du client et domaines autorisés. */
export function EspaceIdentite({ e }: { e: EspaceClient }) {
  const [nouveau, setNouveau] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const ajouter = () => void e.agir(() => espaceRepo.addDomaine(e.clientId, nouveau)).then(() => setNouveau(""));
  return (
    <div className="flex flex-col gap-5">
      <div>
        <SousTitre>Logo</SousTitre>
        {e.logoUrl && (
          <div className="mb-3 inline-flex rounded-2xl border border-border bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#fff_0%_50%)] bg-[length:16px_16px] p-4">
            <img src={e.logoUrl} alt="Logo du client" className="h-16 max-w-[260px] object-contain" />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={BTN_SECONDAIRE} disabled={e.busy} onClick={() => fileRef.current?.click()}>
            <Upload className="size-3.5" /> {e.info?.logo_path ? "Remplacer le logo" : "Téléverser un logo"}
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/svg+xml" className="hidden"
                 onChange={(ev) => ev.target.files?.[0] && void e.onLogo(ev.target.files[0])} />
          {e.info?.logo_path
            ? <Badge className={TEINTE.ok}>Enregistré · {e.info.logo_sha256?.slice(0, 10)}…</Badge>
            : <Badge className={TEINTE.alerte}>Manquant</Badge>}
        </div>
        <p className="mt-2 text-[12px] text-muted-foreground">
          PNG ou SVG à fond transparent, hauteur ≥ 200 px. Apposé uniquement sur les documents qui l'admettent (jamais les documents médicaux).
        </p>
      </div>
      <div>
        <SousTitre>Domaines autorisés</SousTitre>
        <div className="mb-2 flex flex-wrap gap-2">
          {e.domaines.map((d) => (
            <span key={d.id} className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-[12.5px] font-medium text-avisdoc-ink">
              @{d.domaine}
              <button type="button" aria-label={`Retirer ${d.domaine}`} className="text-muted-foreground hover:text-avisdoc-coral" onClick={() => void e.agir(() => espaceRepo.removeDomaine(d.id))}>
                <X className="size-3" />
              </button>
            </span>
          ))}
          {e.domaines.length === 0 && <Vide>Aucun domaine.</Vide>}
        </div>
        <form onSubmit={(ev) => { ev.preventDefault(); ajouter(); }} className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor={`nouveau-domaine-${e.clientId}`}>Domaine</label>
          <input id={`nouveau-domaine-${e.clientId}`} className={cn(CHAMP, "min-w-0 flex-1")} placeholder="acme.fr" value={nouveau} onChange={(ev) => setNouveau(ev.target.value)} />
          <button type="submit" className={BTN_SECONDAIRE} disabled={e.busy || !nouveau.trim()}>Ajouter</button>
        </form>
      </div>
    </div>
  );
}

/** Documents générés pour le client. */
export function EspaceDocuments({ e }: { e: EspaceClient }) {
  const job = e.jobs[0];
  return (
    <div className="flex flex-col gap-2">
      {job && job.statut !== "termine" && (
        <p className="text-[12px] text-muted-foreground">
          Génération : {job.statut}{job.erreur ? ` — ${job.erreur}` : "…"}
        </p>
      )}
      {e.docs.length === 0 ? (
        <Vide>{e.signe ? "Génération en cours ou logo manquant." : "Passez le client à « Signé » (avec un logo) pour générer."}</Vide>
      ) : (
        <ListeBordee>
          {e.docs.map((d) => (
            <div key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
              <button type="button" className="min-w-0 flex-1 truncate text-left font-medium text-avisdoc-ink hover:text-avisdoc-teal" onClick={() => void e.ouvrir(d)}>
                {d.titre}
              </button>
              <span className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
                <span>{d.phase}</span>
                <Badge className={TEINTE.neutre}>{d.acces}</Badge>
                <span>v{d.version}</span>
                <button type="button" onClick={() => void e.ouvrir(d)} aria-label={`Ouvrir ${d.titre}`} className="rounded-full p-1 hover:bg-muted hover:text-avisdoc-ink">
                  <ExternalLink className="size-3.5" />
                </button>
              </span>
            </div>
          ))}
        </ListeBordee>
      )}
    </div>
  );
}

/** Bouton « Régénérer » des documents. */
export function BoutonRegenerer({ e }: { e: EspaceClient }) {
  return (
    <button type="button" className={BTN_SECONDAIRE.replace("h-9", "h-8")} disabled={e.busy || !e.signe} onClick={() => void e.regenerer()}
            title="Vide le cache et relance la génération avec le code à jour">
      <RefreshCw className="size-3.5" /> Régénérer
    </button>
  );
}

/** Bouton « (Re)envoyer les liens à tous ». */
export function BoutonInviterTous({ e, className }: { e: EspaceClient; className?: string }) {
  return (
    <button type="button" className={cn(BTN_SOMBRE, className)} disabled={e.busy || e.users.length === 0} onClick={() => void e.inviter()}>
      <Send className="size-3.5" /> Envoyer les liens à tous
    </button>
  );
}

/** Version groupée (fiche projet, fiche client) : tout l'espace dans une carte. */
export default function EspaceClientCard({
  clientId,
  bare = false,
}: {
  clientId: string;
  clientName?: string;
  bare?: boolean;
}) {
  const e = useEspaceClient(clientId);
  // En mode « bare » (dans un accordéon), on retire la carte englobante et le
  // libellé de section redondant avec l'en-tête de l'accordéon.
  const Wrap: ElementType = bare ? "div" : Card;
  return (
    <Wrap className={cn("flex flex-col gap-5", !bare && "p-5")}>
      <div className="flex items-center justify-between gap-2">
        {!bare && <SectionLabel>Espace client</SectionLabel>}
        {!e.signe && <Badge className={TEINTE.neutre}>S'active au passage à « Signé »</Badge>}
      </div>
      <EspaceMessages e={e} />
      <EspaceIdentite e={e} />
      <div>
        <SousTitre action={<BoutonInviterTous e={e} className="h-8" />}>Utilisateurs de l'espace</SousTitre>
        <EspaceUtilisateurs e={e} />
      </div>
      <div>
        <SousTitre action={<BoutonRegenerer e={e} />}>Documents générés ({e.docs.length})</SousTitre>
        <EspaceDocuments e={e} />
      </div>
    </Wrap>
  );
}
