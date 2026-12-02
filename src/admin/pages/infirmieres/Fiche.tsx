import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Ban, CheckCircle2, Download, ExternalLink, FileSignature, Mail, MoreHorizontal, RotateCcw, Trash2, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";
import type { ReqDossier, ReqInscription, ReqPiece } from "../../req/types";
import {
  ETAT_BADGE,
  ETAT_LABEL,
  MOTIF_LABEL,
  PIECE_ETAT_LABEL,
  PIECE_TYPE_LABEL,
  type MotifRefus,
} from "../../req/types";
import { reqRepo } from "../../req/reqRepo";
import { frDate } from "../../lib/format";
import { Badge, Card, Modal, SectionLabel } from "../../components/ui";
import { confirmer } from "../../components/Confirmation";
import { FORMATION, formationEnLigne } from "../../../../supabase/functions/_shared/formation-contenu";
import { DEROULEMENT_LABEL } from "../../../../supabase/functions/_shared/compte-rendu";
import ActionModal, { type ActionMotif } from "./ActionModal";
import { actionsPossibles, ETATS_TERMINAUX } from "../../req/types";
import { cn } from "@/lib/utils";
import { anneesOrdre } from "../../../../supabase/functions/_shared/ordre";

function Ligne({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex gap-2 py-1 text-[13px]">
      <span className="w-40 shrink-0 text-muted-foreground">{k}</span>
      <span className="min-w-0 flex-1 text-avisdoc-ink">{v}</span>
    </div>
  );
}

function Case({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 py-1 text-[13px] text-avisdoc-ink">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="mt-0.5" />
      <span>{children}</span>
    </label>
  );
}

/** A3 — contrôle d'une pièce : aperçu + grille selon le type. */
function ControleModal({ piece, ins, onClose, onDone }: { piece: ReqPiece; ins: ReqInscription; onClose: () => void; onDone: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"valider" | "refuser">("valider");

  // Champs de validation selon le type.
  const [rcp, setRcp] = useState({ assureur: piece.assureur ?? "", police: piece.police ?? "", dateFin: piece.dateFin ?? "", c1: false, c2: false, c3: false });
  const [urssaf, setUrssaf] = useState({ dateEmission: piece.dateEmission ?? "", codeVerifie: false });
  // Pièce d'identité : pas de RPPS (absent d'une CNI) — on vérifie nom + naissance.
  const [ident, setIdent] = useState({ nomOk: false, naissanceOk: false, lieuOk: false });
  // Ordre : année déclarée par le requérant, à confirmer (ou corriger) sur la pièce.
  const [ordre, setOrdre] = useState({ annee: piece.anneeInscription ?? new Date().getFullYear(), nomOk: false });
  const anneeOrdre = ordre.annee;
  const anneeOrdreOk = anneesOrdre().includes(anneeOrdre);
  const [motif, setMotif] = useState<MotifRefus | "">("");
  const [autre, setAutre] = useState("");

  useEffect(() => {
    void reqRepo.pieceUrl(piece).then(setUrl);
  }, [piece]);

  const valideOk =
    piece.type === "rcp"
      ? rcp.assureur && rcp.police && rcp.dateFin && rcp.c1 && rcp.c2 && rcp.c3
      : piece.type === "urssaf"
        ? urssaf.dateEmission && urssaf.codeVerifie
        : piece.type === "ordre"
          ? anneeOrdreOk && ordre.nomOk
          : ident.nomOk && ident.naissanceOk && ident.lieuOk;
  const refusOk = motif && (motif !== "autre" || autre.trim());

  const soumettre = async () => {
    setBusy(true);
    try {
      if (mode === "refuser") {
        await reqRepo.controlerPiece({
          pieceId: piece.id,
          decision: "refuser",
          motif: motif === "autre" ? `autre: ${autre.trim()}` : (motif as string),
        });
        toast.success("Pièce refusée.");
      } else {
        await reqRepo.controlerPiece({
          pieceId: piece.id,
          decision: "valider",
          assureur: rcp.assureur || undefined,
          police: rcp.police || undefined,
          dateFin: piece.type === "rcp" ? rcp.dateFin : undefined,
          dateEmission: piece.type === "urssaf" ? urssaf.dateEmission : undefined,
          codeUrssafVerifie: piece.type === "urssaf" ? urssaf.codeVerifie : undefined,
          anneeInscription: piece.type === "ordre" ? anneeOrdre : undefined,
        });
        toast.success("Pièce validée.");
      }
      onDone();
    } catch (e) {
      console.error(e);
      toast.error("Le contrôle a échoué.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} width={860}>
      <h2 className="font-display text-lg font-semibold text-avisdoc-ink">
        Contrôle — {PIECE_TYPE_LABEL[piece.type]}
      </h2>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {/* Aperçu */}
        <div className="h-[55vh] overflow-hidden rounded-xl border border-border bg-muted/40">
          {url ? (
            <iframe title="Pièce" src={url} className="size-full border-0" />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Chargement de la pièce…
            </div>
          )}
        </div>

        {/* Grille */}
        <div className="flex flex-col">
          <div className="mb-3 flex gap-1 rounded-full border border-border bg-card p-1 text-[13px] font-semibold">
            <button
              type="button"
              onClick={() => setMode("valider")}
              className={cn("flex-1 rounded-full px-3 py-1.5", mode === "valider" ? "bg-avisdoc-ink text-white" : "text-muted-foreground")}
            >
              Valider
            </button>
            <button
              type="button"
              onClick={() => setMode("refuser")}
              className={cn("flex-1 rounded-full px-3 py-1.5", mode === "refuser" ? "bg-avisdoc-coral text-white" : "text-muted-foreground")}
            >
              Refuser
            </button>
          </div>

          {mode === "valider" ? (
            <div className="flex flex-col gap-1">
              {piece.type === "rcp" && (
                <>
                  <input className="hub-input rounded-lg border border-border bg-card px-3 py-2 text-[13px] outline-none focus:border-avisdoc-teal" placeholder="Assureur" value={rcp.assureur} onChange={(e) => setRcp((s) => ({ ...s, assureur: e.target.value }))} />
                  <input className="hub-input rounded-lg border border-border bg-card px-3 py-2 text-[13px] outline-none focus:border-avisdoc-teal" placeholder="N° de police" value={rcp.police} onChange={(e) => setRcp((s) => ({ ...s, police: e.target.value }))} />
                  <label className="text-[12px] font-semibold text-muted-foreground">
                    Date de fin de validité
                    <input type="date" className="hub-input mt-0.5 w-full rounded-lg border border-border bg-card px-3 py-2 text-[13px] outline-none focus:border-avisdoc-teal" value={rcp.dateFin} onChange={(e) => setRcp((s) => ({ ...s, dateFin: e.target.value }))} />
                  </label>
                  <div className="mt-2 border-t border-border pt-2">
                    <Case on={rcp.c1} set={(v) => setRcp((s) => ({ ...s, c1: v }))}>Nomme le requérant</Case>
                    <Case on={rcp.c2} set={(v) => setRcp((s) => ({ ...s, c2: v }))}>Mentionne l'exercice libéral</Case>
                    <Case on={rcp.c3} set={(v) => setRcp((s) => ({ ...s, c3: v }))}>Couvre la date du jour</Case>
                  </div>
                </>
              )}
              {piece.type === "urssaf" && (
                <>
                  <label className="text-[12px] font-semibold text-muted-foreground">
                    Date d'émission
                    <input type="date" className="hub-input mt-0.5 w-full rounded-lg border border-border bg-card px-3 py-2 text-[13px] outline-none focus:border-avisdoc-teal" value={urssaf.dateEmission} onChange={(e) => setUrssaf((s) => ({ ...s, dateEmission: e.target.value }))} />
                  </label>
                  <p className="mt-1 text-[12px] text-muted-foreground">Date déclarée par le requérant (à vérifier sur la pièce). Validité = date + 6 mois (RI-05).</p>
                  <div className="mt-2 border-t border-border pt-2">
                    <Case on={urssaf.codeVerifie} set={(v) => setUrssaf((s) => ({ ...s, codeVerifie: v }))}>
                      Code de sécurité vérifié sur le site de l'URSSAF
                    </Case>
                  </div>
                </>
              )}
              {piece.type === "ordre" && (
                <>
                  <label className="text-[12px] font-semibold text-muted-foreground">
                    Année de l'attestation
                    <select className="hub-input mt-0.5 w-full rounded-lg border border-border bg-card px-3 py-2 text-[13px] outline-none focus:border-avisdoc-teal" value={ordre.annee} onChange={(e) => setOrdre((s) => ({ ...s, annee: Number(e.target.value) }))}>
                      {anneesOrdre().map((a) => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </label>
                  <p className="mt-1 text-[12px] text-muted-foreground">Déclarée par le requérant — corrigez-la si l'attestation porte une autre année. Valable jusqu'au 31/12.</p>
                  <div className="mt-2 border-t border-border pt-2">
                    <Case on={ordre.nomOk} set={(v) => setOrdre((s) => ({ ...s, nomOk: v }))}>
                      Nomme le requérant — <span className="font-semibold">{ins.prenom} {ins.nom}</span>
                    </Case>
                  </div>
                </>
              )}
              {piece.type === "identite" && (
                <div className="border-t border-border pt-2">
                  <p className="pb-1 text-[12px] text-muted-foreground">Vérifier la concordance avec la pièce :</p>
                  <p className="pb-1 text-[11.5px] text-muted-foreground">RGPD : le fichier est supprimé dès la validation ou le refus ; seule la trace du contrôle reste.</p>
                  <Case on={ident.nomOk} set={(v) => setIdent((s) => ({ ...s, nomOk: v }))}>
                    Nom et prénom — <span className="font-semibold">{ins.prenom} {ins.nom}</span>
                  </Case>
                  <Case on={ident.naissanceOk} set={(v) => setIdent((s) => ({ ...s, naissanceOk: v }))}>
                    Date de naissance — <span className="font-semibold">{ins.dateNaissance ? frDate(ins.dateNaissance) : "non renseignée"}</span>
                  </Case>
                  <Case on={ident.lieuOk} set={(v) => setIdent((s) => ({ ...s, lieuOk: v }))}>
                    Lieu de naissance — <span className="font-semibold">{ins.lieuNaissance || "non renseigné"}</span>
                  </Case>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <select
                value={motif}
                onChange={(e) => setMotif(e.target.value as MotifRefus)}
                className="hub-input rounded-lg border border-border bg-card px-3 py-2 text-[13px] outline-none focus:border-avisdoc-teal"
              >
                <option value="">Motif du refus…</option>
                {(Object.keys(MOTIF_LABEL) as MotifRefus[]).map((m) => (
                  <option key={m} value={m}>{MOTIF_LABEL[m]}</option>
                ))}
              </select>
              {motif === "autre" && (
                <input className="hub-input rounded-lg border border-border bg-card px-3 py-2 text-[13px] outline-none focus:border-avisdoc-teal" placeholder="Préciser le motif" value={autre} onChange={(e) => setAutre(e.target.value)} />
              )}
            </div>
          )}

          <div className="mt-auto flex justify-end gap-2 pt-4">
            <button type="button" onClick={onClose} className="hub-btn-outline rounded-full border-[1.5px] border-border px-4 py-2 text-[13px] font-bold text-avisdoc-ink">
              Annuler
            </button>
            {mode === "valider" ? (
              <button type="button" onClick={() => void soumettre()} disabled={busy || !valideOk} className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-5 py-2 text-[13px] font-bold text-white disabled:opacity-40">
                <CheckCircle2 className="size-4" /> Valider
              </button>
            ) : (
              <button type="button" onClick={() => void soumettre()} disabled={busy || !refusOk} className="inline-flex items-center gap-1.5 rounded-full bg-avisdoc-coral px-5 py-2 text-[13px] font-bold text-white disabled:opacity-40">
                <XCircle className="size-4" /> Refuser
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** L'équipe ajoute une pièce au dossier : RCP, URSSAF, ou attestation annuelle d'inscription à l'Ordre (avec l'année). */
function AjoutPiece({ inscriptionId, onDone }: { inscriptionId: string; onDone: () => void }) {
  const [type, setType] = useState<"ordre" | "rcp" | "urssaf">("ordre");
  const [annee, setAnnee] = useState(new Date().getFullYear());
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pret = !!file;

  const envoyer = async () => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Fichier trop volumineux (10 Mo max).");
      return;
    }
    setBusy(true);
    try {
      await reqRepo.deposerPieceEquipe({ inscriptionId, type, file, anneeInscription: type === "ordre" ? annee : undefined });
      toast.success(type === "ordre" ? "Attestation d'inscription à l'Ordre enregistrée." : "Pièce déposée — à contrôler.");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      onDone();
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "Le dépôt a échoué.");
    } finally {
      setBusy(false);
    }
  };

  const champ = "hub-input rounded-lg border border-border bg-card px-3 py-2 text-[13px] outline-none focus:border-avisdoc-teal";
  return (
    <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-border bg-muted/30 p-3">
      <label className="flex flex-col text-[12px] font-semibold text-muted-foreground">
        Ajouter une pièce
        <select value={type} onChange={(e) => setType(e.target.value as typeof type)} className={cn(champ, "mt-0.5")}>
          <option value="ordre">{PIECE_TYPE_LABEL.ordre}</option>
          <option value="rcp">{PIECE_TYPE_LABEL.rcp}</option>
          <option value="urssaf">{PIECE_TYPE_LABEL.urssaf}</option>
        </select>
      </label>
      {type === "ordre" && (
        <label className="flex flex-col text-[12px] font-semibold text-muted-foreground">
          Année de l'attestation
          <select value={annee} onChange={(e) => setAnnee(Number(e.target.value))} className={cn(champ, "mt-0.5 w-28")}>
            {anneesOrdre().map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
      )}
      <input ref={fileRef} type="file" accept="image/*,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="max-w-[260px] text-[12.5px]" />
      <button type="button" onClick={() => void envoyer()} disabled={busy || !pret} className="inline-flex items-center gap-1.5 rounded-full bg-avisdoc-ink px-4 py-2 text-[12.5px] font-bold text-white disabled:opacity-40">
        <Upload className="size-3.5" /> {busy ? "Envoi…" : "Enregistrer"}
      </button>
      <p className="w-full text-[11.5px] text-muted-foreground">
        La pièce d'identité n'est pas conservée (RGPD) : son fichier est supprimé dès qu'elle est contrôlée.
      </p>
    </div>
  );
}

/** Ligne d'une liste de définitions (fiche) ; « — » si vide. */
function Info({ k, v }: { k: string; v?: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="m-0 min-w-0 break-words font-medium text-avisdoc-ink">{v || "—"}</dd>
    </>
  );
}

/** Indicateur chiffré avec barre de progression (formation, quiz). */
function Indicateur({ titre, valeur, progression, detail, alerte = false }: {
  titre: string; valeur: string; progression: number; detail: string; alerte?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
      <span className="text-[12px] font-semibold text-muted-foreground">{titre}</span>
      <span className="text-[20px] font-bold text-avisdoc-ink">{valeur}</span>
      <div className="h-1.5 overflow-hidden rounded-full bg-border">
        <div className={cn("h-full rounded-full", alerte ? "bg-avisdoc-coral" : "bg-avisdoc-teal")} style={{ width: `${Math.min(100, progression)}%` }} />
      </div>
      <span className="text-[12px] text-muted-foreground">{detail}</span>
    </div>
  );
}

/** Libellés lisibles des évènements de l'historique. */
const ACTION_HISTORIQUE: Record<string, string> = {
  invitation: "Invitation envoyée",
  lien_renvoye: "Lien de connexion renvoyé",
  lien_echec: "Échec de l'envoi du lien",
  piece_deposee: "Pièce déposée",
  piece_validee: "Pièce validée",
  piece_refusee: "Pièce refusée",
  dossier_soumis: "Dossier soumis",
  contrat_envoye: "Contrat envoyé",
  contrat_signe: "Contrat signé",
  contrat_bloque: "Contrat bloqué",
  contrat_echec: "Échec de l'envoi du contrat",
  formation_video_vue: "Vidéo de formation vue",
  formation_video_validee: "Vidéo de formation validée par l'équipe",
  formation_terminee: "Formation terminée",
  quiz_reussi: "Quiz réussi",
  quiz_echoue: "Quiz échoué",
  suspendue: "Inscription suspendue",
  suspendre: "Inscription suspendue",
  refuser: "Inscription refusée",
  resilier: "Inscription résiliée",
  reactivee: "Inscription réactivée",
  cr_demande: "Compte rendu demandé",
  cr_relance: "Compte rendu relancé",
};

export default function Fiche() {
  const { id } = useParams<{ id: string }>();
  const [dossier, setDossier] = useState<ReqDossier | null>(null);
  const [loading, setLoading] = useState(true);
  const [controle, setControle] = useState<ReqPiece | null>(null);
  const [action, setAction] = useState<ActionMotif | null>(null);
  const [envoiContrat, setEnvoiContrat] = useState(false);
  const [histOuvert, setHistOuvert] = useState(false);
  const [menuOuvert, setMenuOuvert] = useState(false);
  const [ajoutOuvert, setAjoutOuvert] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const navigate = useNavigate();

  const charger = useCallback(async () => {
    if (!id) return;
    try {
      setDossier(await reqRepo.dossier(id));
    } catch (e) {
      console.error(e);
      toast.error("Dossier introuvable.");
    } finally {
      setLoading(false);
    }
  }, [id]);
  useEffect(() => {
    void charger();
  }, [charger]);

  const consulter = async (p: ReqPiece) => {
    const url = await reqRepo.pieceUrl(p);
    if (url) window.open(url, "_blank", "noopener");
    else toast.info("Pièce indisponible.");
  };

  const envoyerContrat = async () => {
    if (!id) return;
    setEnvoiContrat(true);
    try {
      const { emailEnvoye } = await reqRepo.envoyerContrat(id);
      toast.success(emailEnvoye ? "Contrat envoyé par e-mail." : "Contrat créé et prêt à signer.");
      void charger();
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "L'envoi du contrat a échoué.");
      void charger(); // recharge l'historique (la trace de l'échec vient d'être écrite)
    } finally {
      setEnvoiContrat(false);
    }
  };

  const ouvrirFacture = async (path: string) => {
    const url = await reqRepo.factureUrl(path);
    if (url) window.open(url, "_blank", "noopener");
    else toast.info("Facture indisponible.");
  };

  const telechargerContrat = async (path: string) => {
    const url = await reqRepo.contratUrl(path);
    if (url) window.open(url, "_blank", "noopener");
    else toast.info("Document indisponible.");
  };

  const reactiver = async () => {
    if (!id) return;
    try {
      await reqRepo.reactiver(id);
      toast.success("Inscription réactivée.");
      void charger();
    } catch (e) {
      console.error(e);
      toast.error("La réactivation a échoué.");
    }
  };

  const validerVideo = async () => {
    if (!id || !dossier) return;
    const ok = await confirmer({
      titre: "Valider la vidéo de formation ?",
      message: `La vidéo sera marquée comme vue pour ${dossier.inscription.prenom} ${dossier.inscription.nom}, comme si elle l'avait regardée en entier. Le quiz reste à réussir.`,
      action: "Valider la vidéo",
    });
    if (!ok) return;
    setOccupe(true);
    try {
      await reqRepo.validerVideo(id);
      toast.success("Vidéo de formation validée.");
      await charger();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Validation impossible.");
    } finally {
      setOccupe(false);
    }
  };

  const reinitialiser = async () => {
    if (!id) return;
    try {
      await reqRepo.reinitialiser(id);
      toast.success("Dossier réinitialisé — le requérant peut recommencer.");
      void charger();
    } catch (e) {
      console.error(e);
      toast.error("La réinitialisation a échoué.");
    }
  };

  const renvoyer = async () => {
    if (!id || !dossier) return;
    setOccupe(true);
    try {
      await reqRepo.renvoyerLien(id);
      toast.success(`Lien de connexion renvoyé à ${dossier.inscription.email}.`);
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "L'envoi a échoué.");
    } finally {
      setOccupe(false);
      void charger(); // l'envoi (ou son échec) est tracé dans l'historique
    }
  };

  const supprimer = async () => {
    if (!id || !dossier) return;
    const nom = `${dossier.inscription.prenom} ${dossier.inscription.nom}`;
    const ok = await confirmer({
      titre: `Supprimer le profil de ${nom} ?`,
      message: "Le dossier, ses pièces, ses contrats, son historique et son accès au portail sont effacés. C'est définitif.",
      action: "Supprimer",
      definitif: true,
    });
    if (!ok) return;
    setOccupe(true);
    try {
      await reqRepo.supprimer(id);
      toast.success(`Profil de ${nom} supprimé.`);
      navigate("/requerants");
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "La suppression a échoué.");
      setOccupe(false);
    }
  };

  const confirmerAction = async (motif: string) => {
    if (!id || !action) return;
    try {
      await reqRepo.action(id, action, motif);
      toast.success("Inscription mise à jour.");
      setAction(null);
      void charger();
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "L'action a échoué.");
    }
  };

  if (loading) return <div className="py-16 text-center text-sm text-muted-foreground">Chargement…</div>;
  if (!dossier) {
    return (
      <div className="py-16 text-center text-sm text-muted-foreground">
        <Link to="/requerants" className="text-avisdoc-teal hover:underline">← Retour aux requérants</Link>
      </div>
    );
  }

  const { inscription: i, pieces, contrats, historique, journees, historiques, quiz } = dossier;
  const terminal = ETATS_TERMINAUX.includes(i.etat);
  const possible = actionsPossibles(i.etat);

  // Éligibilité à l'affectation (RI-01) : active + RCP & URSSAF valides et non échues.
  const today = new Date().toISOString().slice(0, 10);
  const latestOf = (t: ReqPiece["type"]) => pieces.find((p) => p.type === t); // triées version desc
  const pieceOk = (t: ReqPiece["type"]) => {
    const p = latestOf(t);
    return p?.etat === "validee" && !!p.dateFin && p.dateFin >= today;
  };
  const eligible = i.etat === "active" && pieceOk("rcp") && pieceOk("urssaf");
  const lieuExercice = [i.adresse, [i.codePostal, i.ville].filter(Boolean).join(" ")].filter(Boolean).join(", ");

  // ── Parcours : Dossier → Formation → Quiz → Contrat → Actif ─────────────────────
  const actifOuSuspendu = i.etat === "active" || i.etat === "suspendue";
  const dossierFait = actifOuSuspendu || ["pret_a_signer", "contrat_envoye"].includes(i.etat);
  const dossierSoumis = !["invitee", "a_completer"].includes(i.etat);
  const formationFaite = actifOuSuspendu || !!i.formationTermineeLe || !formationEnLigne();
  const quizFait = actifOuSuspendu || !!i.quizReussiLe;
  const contratSigne = actifOuSuspendu || contrats.some((c) => c.statut === "signe");
  const etapes: { nom: string; fait: boolean; detail: string }[] = [
    { nom: "Dossier", fait: dossierFait, detail: dossierFait ? "validé" : dossierSoumis ? "en vérification" : "en cours" },
    {
      nom: "Formation", fait: formationFaite,
      detail: !formationEnLigne() ? "pas en ligne" : i.formationTermineeLe ? "vidéo vue" : `vidéo vue à ${i.formationVideoCouverture ?? 0} %`,
    },
    {
      nom: "Quiz", fait: quizFait,
      detail: i.quizReussiLe ? `${i.quizScore}/${i.quizTotal}` : i.quizTentatives ? `${i.quizTentatives} essai(s)` : "pas passé",
    },
    {
      nom: "Contrat", fait: contratSigne,
      detail: contratSigne ? "signé" : i.etat === "contrat_envoye" ? "envoyé" : i.etat === "pret_a_signer" ? "à envoyer" : "à venir",
    },
    { nom: "Actif", fait: i.etat === "active", detail: i.etat === "active" ? "oui" : i.etat === "suspendue" ? "suspendu" : "" },
  ];
  const enCours = etapes.findIndex((e) => !e.fait);

  // ── Prochaine action ────────────────────────────────────────────────────────────
  const aControler = pieces.filter((p) => p.etat === "deposee");
  const crManquants = journees.filter((j) => !j.cr && j.date <= today);
  const dans30j = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const expirantes = (["rcp", "urssaf", "ordre"] as const)
    .map((t) => latestOf(t))
    .filter((p): p is ReqPiece => !!p && p.etat === "validee" && !!p.dateFin && p.dateFin <= dans30j);
  let prochaine: { titre: string; detail?: string; bouton?: { label: string; onClick: () => void; disabled?: boolean } } | null = null;
  if (terminal) prochaine = null;
  else if (aControler.length) {
    prochaine = {
      titre: `Contrôler ${aControler.length} pièce${aControler.length > 1 ? "s" : ""} déposée${aControler.length > 1 ? "s" : ""} : ${aControler.map((p) => PIECE_TYPE_LABEL[p.type]).join(", ")}`,
      detail: i.etat === "active" ? undefined : "Une fois validées, le contrat pourra être envoyé à la signature.",
      bouton: { label: aControler.length > 1 ? "Contrôler la première" : "Contrôler", onClick: () => setControle(aControler[0]) },
    };
  } else if (i.etat === "pret_a_signer") {
    prochaine = {
      titre: "Dossier complet : envoyer le contrat à la signature",
      detail: "Le requérant le reçoit par e-mail (Yousign).",
      bouton: { label: envoiContrat ? "Envoi…" : "Envoyer le contrat", onClick: () => void envoyerContrat(), disabled: envoiContrat },
    };
  } else if (i.etat === "suspendue") {
    prochaine = {
      titre: "Inscription suspendue",
      detail: i.motif ?? undefined,
      bouton: { label: "Réactiver", onClick: () => void reactiver() },
    };
  } else if (i.etat === "invitee" || i.etat === "a_completer") {
    prochaine = {
      titre: "En attente du dossier du requérant",
      detail: i.etat === "a_completer" ? "Une pièce a été refusée : le requérant doit la redéposer." : "Il complète ses informations et dépose ses documents sur requerant.avisdoc.fr.",
      bouton: possible.renvoyer ? { label: "Renvoyer le lien", onClick: () => void renvoyer(), disabled: occupe } : undefined,
    };
  } else if (dossierFait && !formationFaite) {
    prochaine = {
      titre: "En attente : le requérant doit regarder la vidéo de formation",
      detail: `Vue à ${i.formationVideoCouverture ?? 0} % pour l'instant.`,
      bouton: i.formationVideoVueLe ? undefined : { label: "Valider la vidéo", onClick: () => void validerVideo(), disabled: occupe },
    };
  } else if (dossierFait && !quizFait) {
    prochaine = { titre: "En attente : le requérant doit réussir le quiz", detail: i.quizTentatives ? `${i.quizTentatives} essai(s), meilleur score ${i.quizScore}/${i.quizTotal}.` : "Pas encore passé." };
  } else if (i.etat === "contrat_envoye") {
    prochaine = { titre: "En attente de la signature du contrat", detail: "Le lien de signature est dans la carte Contrat." };
  } else if (crManquants.length) {
    prochaine = { titre: `${crManquants.length} compte${crManquants.length > 1 ? "s" : ""} rendu${crManquants.length > 1 ? "s" : ""} de journée manquant${crManquants.length > 1 ? "s" : ""}`, detail: "Le requérant est relancé automatiquement par e-mail." };
  } else if (expirantes.length) {
    prochaine = {
      titre: `${expirantes.map((p) => PIECE_TYPE_LABEL[p.type]).join(", ")} : expire${expirantes.length > 1 ? "nt" : ""} bientôt`,
      detail: expirantes.map((p) => `${PIECE_TYPE_LABEL[p.type]} le ${frDate(p.dateFin!)}`).join(" · ") + ". Le requérant a été prévenu par e-mail.",
    };
  }

  // ── Pièces : dernière version par type, versions précédentes repliées ──────────────
  const TYPES_PIECES: ReqPiece["type"][] = ["identite", "rcp", "urssaf", "ordre"];
  const dernieres = TYPES_PIECES.map((t) => latestOf(t)).filter((p): p is ReqPiece => !!p);
  const anciennes = pieces.filter((p) => !dernieres.includes(p));
  const detailPiece = (p: ReqPiece) => {
    if (p.type === "identite") return p.storagePath ? "" : "Fichier supprimé après contrôle (RGPD)";
    if (p.type === "rcp") return [p.assureur, p.police && `police ${p.police}`, p.dateFin && `jusqu'au ${frDate(p.dateFin)}`].filter(Boolean).join(" · ");
    if (p.type === "urssaf") return [p.dateEmission && `du ${frDate(p.dateEmission)}`, p.dateFin && `jusqu'au ${frDate(p.dateFin)}`].filter(Boolean).join(" · ");
    return [p.anneeInscription && `année ${p.anneeInscription}`, p.dateFin && `jusqu'au ${frDate(p.dateFin)}`].filter(Boolean).join(" · ");
  };
  const badgePiece = (e: ReqPiece["etat"]) =>
    e === "validee" ? "bg-emerald-100 text-emerald-700"
      : e === "refusee" ? "bg-rose-100 text-rose-700"
        : e === "expiree" ? "bg-orange-100 text-orange-700"
          : e === "deposee" ? "bg-amber-100 text-amber-800"
            : "bg-slate-100 text-slate-600";
  const LignePiece = ({ p, ancienne = false }: { p: ReqPiece; ancienne?: boolean }) => (
    <div className={cn(
      "grid grid-cols-1 items-center gap-x-3 gap-y-1 border-b border-border/60 px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,2fr)_auto_auto]",
      p.etat === "deposee" && !ancienne && "bg-amber-50/50",
    )}>
      <div className="min-w-0">
        <div className="text-[13.5px] font-semibold text-avisdoc-ink">{PIECE_TYPE_LABEL[p.type]}</div>
        <div className="text-[11.5px] text-muted-foreground">
          v{p.version}{p.controleeLe ? ` · contrôlée le ${frDate(p.controleeLe.slice(0, 10))}` : ""}
        </div>
      </div>
      <div className="min-w-0 text-[12.5px] text-muted-foreground">
        {detailPiece(p)}
        {p.motif && <span className="block text-avisdoc-coral">{MOTIF_LABEL[p.motif as MotifRefus] ?? p.motif}</span>}
      </div>
      <Badge className={cn("justify-self-start", badgePiece(p.etat))}>{p.etat === "deposee" ? "À contrôler" : PIECE_ETAT_LABEL[p.etat]}</Badge>
      <div className="flex gap-1.5 sm:justify-end">
        {p.storagePath && (
          <button type="button" onClick={() => void consulter(p)} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1.5 text-[11.5px] font-bold text-avisdoc-ink transition-[filter] hover:brightness-95">
            <ExternalLink className="size-3" /> Consulter
          </button>
        )}
        {p.etat === "deposee" && (
          <button type="button" onClick={() => setControle(p)} className="inline-flex items-center gap-1 rounded-full bg-avisdoc-ink px-3 py-1.5 text-[11.5px] font-bold text-white">
            Contrôler
          </button>
        )}
      </div>
    </div>
  );

  // ── Historique ──────────────────────────────────────────────────────────────────
  const histVisible = histOuvert ? historique : historique.slice(0, 4);
  const initiales = `${(i.prenom || "?")[0] ?? ""}${(i.nom || "")[0] ?? ""}`.toUpperCase();
  const btnSecondaire = "inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-[12.5px] font-semibold text-avisdoc-ink transition-colors hover:bg-muted disabled:opacity-50";

  return (
    <div className="flex flex-col gap-5">
      <Link to="/requerants" className="inline-flex items-center gap-1.5 self-start text-[13px] font-semibold text-muted-foreground transition-colors hover:text-avisdoc-ink">
        <ArrowLeft className="size-4" /> Requérants
      </Link>

      {/* En-tête : identité, état, actions, parcours */}
      <Card className="flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <div aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-full bg-avisdoc-teal-soft text-[18px] font-bold text-avisdoc-sage">
              {initiales}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-2xl font-semibold text-avisdoc-ink">{i.prenom} {i.nom}</h1>
                <Badge className={ETAT_BADGE[i.etat]}>{ETAT_LABEL[i.etat]}</Badge>
                {eligible && <Badge className="bg-emerald-100 text-emerald-700">Éligible à l'affectation</Badge>}
              </div>
              <div className="mt-1 text-[13px] text-muted-foreground">
                {[i.profession, i.rpps && `RPPS ${i.rpps}`, i.ville, i.createdAt && `inscrit(e) le ${frDate(i.createdAt.slice(0, 10))}`].filter(Boolean).join(" · ")}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {terminal && (
              <button type="button" onClick={() => void reinitialiser()} className={btnSecondaire}>
                <RotateCcw className="size-3.5" /> Réinitialiser
              </button>
            )}
            {possible.renvoyer && (
              <button type="button" onClick={() => void renvoyer()} disabled={occupe} title="Renvoyer le lien de connexion par e-mail" className={btnSecondaire}>
                <Mail className="size-3.5" /> Renvoyer le lien
              </button>
            )}
            {possible.suspendre && (
              <button type="button" onClick={() => setAction("suspendre")} className={btnSecondaire}>
                <Ban className="size-3.5" /> Suspendre
              </button>
            )}
            {possible.refuser && (
              <button type="button" onClick={() => setAction("refuser")} className={btnSecondaire}>
                <XCircle className="size-3.5" /> Refuser
              </button>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOuvert((o) => !o)}
                aria-expanded={menuOuvert}
                aria-label="Plus d'actions"
                className={cn(btnSecondaire, "w-9 justify-center px-0")}
              >
                <MoreHorizontal className="size-4" />
              </button>
              {menuOuvert && (
                <>
                  <button type="button" aria-label="Fermer le menu" className="fixed inset-0 z-10 cursor-default" onClick={() => setMenuOuvert(false)} />
                  <div className="absolute right-0 z-20 mt-1.5 flex w-52 flex-col overflow-hidden rounded-xl border border-border bg-card py-1 shadow-soft">
                    {possible.resilier && (
                      <button type="button" onClick={() => { setMenuOuvert(false); setAction("resilier"); }} className="px-4 py-2.5 text-left text-[13px] text-avisdoc-ink hover:bg-muted">
                        Résilier
                      </button>
                    )}
                    <button type="button" onClick={() => { setMenuOuvert(false); void supprimer(); }} disabled={occupe} className="inline-flex items-center gap-2 px-4 py-2.5 text-left text-[13px] text-avisdoc-coral hover:bg-muted disabled:opacity-50">
                      <Trash2 className="size-3.5" /> Supprimer le profil
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        <ol aria-label="Parcours du requérant" className="grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-5">
          {etapes.map((e, k) => (
            <li key={e.nom} className="flex flex-col gap-2">
              <div className={cn("h-1.5 rounded-full", e.fait ? "bg-avisdoc-teal" : k === enCours && !terminal ? "bg-avisdoc-coral" : "bg-border")} />
              <div className={cn("text-[12.5px] font-semibold", e.fait || k === enCours ? "text-avisdoc-ink" : "text-muted-foreground")}>
                {e.nom}
                {e.detail && <span className="font-normal text-muted-foreground"> · {e.detail}</span>}
              </div>
            </li>
          ))}
        </ol>
      </Card>

      {/* Prochaine action */}
      {prochaine && (
        <section aria-labelledby="prochaine-action" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-avisdoc-ink px-5 py-4 text-white sm:px-6">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-sky-200">Prochaine action</div>
            <h2 id="prochaine-action" className="mt-0.5 text-[16.5px] font-semibold">{prochaine.titre}</h2>
            {prochaine.detail && <p className="mt-0.5 text-[13px] text-slate-300">{prochaine.detail}</p>}
          </div>
          {prochaine.bouton && (
            <button
              type="button"
              onClick={prochaine.bouton.onClick}
              disabled={prochaine.bouton.disabled}
              className="inline-flex h-11 items-center gap-1.5 rounded-full bg-avisdoc-teal px-5 text-[14px] font-bold text-white disabled:opacity-50"
            >
              {i.etat === "pret_a_signer" && !aControler.length && <FileSignature className="size-4" />}
              {i.etat === "suspendue" && !aControler.length && <CheckCircle2 className="size-4" />}
              {prochaine.bouton.label}
            </button>
          )}
        </section>
      )}

      <div className="flex flex-wrap items-start gap-5">
        {/* Colonne principale */}
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-5">
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <SectionLabel className="mb-0">Pièces du dossier</SectionLabel>
              <button type="button" onClick={() => setAjoutOuvert((o) => !o)} className="rounded-full border border-dashed border-border px-3 py-1.5 text-[12px] font-semibold text-avisdoc-ink hover:bg-muted">
                {ajoutOuvert ? "Fermer" : "+ Ajouter une pièce"}
              </button>
            </div>
            {dernieres.length === 0 ? (
              <p className="text-[13px] italic text-muted-foreground">Aucune pièce déposée.</p>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border">
                {dernieres.map((p) => <LignePiece key={p.id} p={p} />)}
              </div>
            )}
            {anciennes.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer text-[12.5px] font-semibold text-muted-foreground">Versions précédentes ({anciennes.length})</summary>
                <div className="mt-2 overflow-hidden rounded-xl border border-border opacity-80">
                  {anciennes.map((p) => <LignePiece key={p.id} p={p} ancienne />)}
                </div>
              </details>
            )}
            {ajoutOuvert && <AjoutPiece inscriptionId={i.id} onDone={() => { setAjoutOuvert(false); void charger(); }} />}
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <SectionLabel className="mb-0">Formation et quiz</SectionLabel>
              {formationEnLigne() && !i.formationVideoVueLe && !terminal && (
                <button
                  type="button"
                  onClick={() => void validerVideo()}
                  disabled={occupe}
                  title="Marquer la vidéo comme vue, par exemple si le requérant l'a suivie en présentiel"
                  className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[12px] font-semibold text-avisdoc-ink transition-colors hover:bg-muted disabled:opacity-50"
                >
                  <CheckCircle2 className="size-3.5" /> Valider la vidéo
                </button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Indicateur
                titre="Vidéo de formation"
                valeur={formationEnLigne() ? `${i.formationVideoVueLe ? 100 : i.formationVideoCouverture ?? 0} %` : "—"}
                progression={formationEnLigne() ? (i.formationVideoVueLe ? 100 : i.formationVideoCouverture ?? 0) : 0}
                detail={!formationEnLigne() ? "Pas encore en ligne" : i.formationVideoVueLe ? `Validée le ${frDate(i.formationVideoVueLe.slice(0, 10))}` : "Pas encore validée"}
              />
              <Indicateur
                titre="Quiz"
                valeur={i.quizTotal ? `${i.quizScore ?? 0} / ${i.quizTotal}` : "—"}
                progression={i.quizTotal ? Math.round(((i.quizScore ?? 0) / i.quizTotal) * 100) : 0}
                detail={i.quizReussiLe
                  ? `Réussi le ${frDate(i.quizReussiLe.slice(0, 10))}${quiz.length > 1 ? ` · ${quiz.length} essais` : ""}`
                  : i.quizTentatives ? `Non réussi · ${i.quizTentatives} essai(s)` : "Pas encore passé"}
                alerte={!i.quizReussiLe && !!i.quizTentatives}
              />
              <Indicateur
                titre="Documents de formation"
                valeur={FORMATION.pdfs.length ? `${FORMATION.pdfs.filter((d) => i.formationPdfsVus?.[d.id]).length} / ${FORMATION.pdfs.length}` : "—"}
                progression={FORMATION.pdfs.length ? Math.round((FORMATION.pdfs.filter((d) => i.formationPdfsVus?.[d.id]).length / FORMATION.pdfs.length) * 100) : 0}
                detail={FORMATION.pdfs.length ? "ouverts" : "Aucun PDF en ligne"}
              />
            </div>
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <SectionLabel className="mb-0">Journées</SectionLabel>
              {journees.length > 0 && (
                <span className="text-[12.5px] text-muted-foreground">
                  {journees.length} suivie{journees.length > 1 ? "s" : ""}
                  {crManquants.length > 0 && ` · ${crManquants.length} compte${crManquants.length > 1 ? "s" : ""} rendu${crManquants.length > 1 ? "s" : ""} manquant${crManquants.length > 1 ? "s" : ""}`}
                </span>
              )}
            </div>
            {journees.length === 0 ? (
              <p className="text-[13px] italic text-muted-foreground">Aucun compte rendu ni facture pour l'instant.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[620px] border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-muted/50 text-left text-[12px] text-muted-foreground">
                      <th scope="col" className="px-4 py-2.5 font-semibold">Date</th>
                      <th scope="col" className="px-4 py-2.5 font-semibold">Client · lieu</th>
                      <th scope="col" className="px-4 py-2.5 font-semibold">Compte rendu</th>
                      <th scope="col" className="px-4 py-2.5 font-semibold">Facture</th>
                    </tr>
                  </thead>
                  <tbody>
                    {journees.map((j) => (
                      <tr key={j.id} className="border-t border-border/60 align-top">
                        <td className="whitespace-nowrap px-4 py-3 font-semibold text-avisdoc-ink">{frDate(j.date)}</td>
                        <td className="px-4 py-3">{[j.client, j.lieu].filter(Boolean).join(" · ") || "—"}</td>
                        <td className="px-4 py-3">
                          {j.cr ? (
                            <>
                              <Badge className={j.cr.realisee ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}>
                                {j.cr.realisee
                                  ? `${j.cr.deroulement ? DEROULEMENT_LABEL[j.cr.deroulement] : "Reçu"}${j.cr.personnesVues != null ? ` · ${j.cr.personnesVues} pers.` : ""}`
                                  : "Annulée"}
                              </Badge>
                              <div className="mt-1 text-[12px] text-muted-foreground">
                                {j.cr.realisee
                                  ? `${j.cr.dossiersTransmis ?? "?"} dossier(s) transmis · matériel ${j.cr.materielOk ? "OK" : "en défaut"}`
                                  : ""}
                                {j.cr.commentaire && <span className="block text-avisdoc-ink">« {j.cr.commentaire} »</span>}
                              </div>
                            </>
                          ) : j.date > today ? (
                            <span className="text-muted-foreground">À venir</span>
                          ) : (
                            <Badge className="bg-rose-100 text-rose-700">Manquant{j.crRappels ? ` · relancé ${j.crRappels}×` : ""}</Badge>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {j.facturePath ? (
                            <button type="button" onClick={() => void ouvrirFacture(j.facturePath!)} className="inline-flex items-center gap-1 font-semibold text-avisdoc-teal hover:underline">
                              <Download className="size-3.5" /> Télécharger
                            </button>
                          ) : (
                            <span className="text-muted-foreground">Non déposée</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {historiques.length > 0 && (
              <div className="mt-5">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-avisdoc-ink">Journées avant la plateforme</h3>
                  <span className="text-[12.5px] text-muted-foreground">
                    {historiques.length} journée{historiques.length > 1 ? "s" : ""} · historique reconstitué, sans compte rendu ni facture
                  </span>
                </div>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full min-w-[620px] border-collapse text-[13px]">
                    <thead>
                      <tr className="bg-muted/50 text-left text-[12px] text-muted-foreground">
                        <th scope="col" className="px-4 py-2.5 font-semibold">Date</th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">Client · lieu</th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">Requis</th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">Patients</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historiques.map((h) => (
                        <tr key={h.id} className="border-t border-border/60 align-top">
                          <td className="whitespace-nowrap px-4 py-3 font-semibold text-avisdoc-ink">{frDate(h.date)}</td>
                          <td className="px-4 py-3">{[h.client, h.lieu].filter(Boolean).join(" · ")}</td>
                          <td className="px-4 py-3">{h.requis ?? <span className="text-muted-foreground">—</span>}</td>
                          <td className="whitespace-nowrap px-4 py-3">
                            {h.patientsVus == null && h.places == null ? (
                              <span className="text-muted-foreground">—</span>
                            ) : (
                              <>
                                {h.patientsVus ?? "?"}
                                {h.places != null && ` / ${h.places}`}
                                {h.patientsIncertain && <span className="text-muted-foreground"> (incertain)</span>}
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </Card>
        </div>

        {/* Colonne latérale */}
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-5">
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <SectionLabel className="mb-0">Informations</SectionLabel>
              <Badge className={i.infosCompletes ? "bg-emerald-100 text-emerald-700" : "bg-orange-100 text-orange-700"}>
                {i.infosCompletes ? "Complètes" : "À compléter"}
              </Badge>
            </div>
            <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] gap-x-3 gap-y-2 text-[13px]">
              <Info k="Civilité" v={i.civilite} />
              <Info k="E-mail" v={i.email} />
              <Info k="Téléphone" v={i.telephone} />
              <Info k="Naissance" v={[i.dateNaissance && frDate(i.dateNaissance), i.lieuNaissance].filter(Boolean).join(" · ")} />
              <Info k="Lieu d'exercice" v={lieuExercice} />
              <Info k="Identité" v={i.identiteSource === "psc" ? "Pro Santé Connect" : i.identiteSource === "secours" ? "Voie de secours" : ""} />
              <Info k="Assurance RCP" v={[i.rcpAssureur, i.rcpPolice && `n° ${i.rcpPolice}`, i.rcpDateFin && `jusqu'au ${frDate(i.rcpDateFin)}`].filter(Boolean).join(" · ")} />
              {i.motif && <Info k="Motif" v={<span className="text-avisdoc-coral">{i.motif}</span>} />}
            </dl>
          </Card>

          <Card className="p-5">
            <SectionLabel className="mb-2">Contrat</SectionLabel>
            {contrats.length === 0 ? (
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                {i.etat === "pret_a_signer"
                  ? "Dossier complet : le contrat peut être envoyé (bandeau « Prochaine action »)."
                  : "Signature électronique (Yousign) une fois les pièces validées, la formation suivie et le quiz réussi."}
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {contrats.map((c) => {
                  const label = c.statut === "signe" ? "Signé" : c.statut === "refuse" ? "Refusé" : c.statut === "expire" ? "Expiré" : "Envoyé";
                  const badge = c.statut === "signe" ? "bg-emerald-100 text-emerald-700" : c.statut === "refuse" ? "bg-rose-100 text-rose-700" : c.statut === "expire" ? "bg-orange-100 text-orange-700" : "bg-indigo-100 text-indigo-700";
                  return (
                    <div key={c.id} className="rounded-xl border border-border/70 p-3">
                      <div className="flex items-center gap-2 text-[13px]">
                        <span className="font-semibold text-avisdoc-ink">Convention {c.modeleVersion}</span>
                        <Badge className={badge}>{label}</Badge>
                      </div>
                      <div className="mt-1 text-[12px] text-muted-foreground">
                        Envoyé le {frDate(c.envoyeLe.slice(0, 10))}{c.signeLe ? ` · signé le ${frDate(c.signeLe.slice(0, 10))}` : ""}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {c.statut === "envoye" && c.signUrl && (
                          <a href={c.signUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[11.5px] font-bold text-avisdoc-ink transition-[filter] hover:brightness-95">
                            <ExternalLink className="size-3" /> Lien de signature
                          </a>
                        )}
                        {c.signedPath && (
                          <button type="button" onClick={() => void telechargerContrat(c.signedPath!)} className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[11.5px] font-bold text-white">
                            <Download className="size-3" /> Contrat signé
                          </button>
                        )}
                        {c.preuvePath && (
                          <button type="button" onClick={() => void telechargerContrat(c.preuvePath!)} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[11.5px] font-bold text-avisdoc-ink transition-[filter] hover:brightness-95">
                            <Download className="size-3" /> Preuve
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <SectionLabel className="mb-0">Historique</SectionLabel>
              {historique.length > 4 && (
                <button type="button" onClick={() => setHistOuvert((o) => !o)} aria-expanded={histOuvert} className="text-[12.5px] font-semibold text-avisdoc-teal hover:underline">
                  {histOuvert ? "Réduire" : `Tout voir (${historique.length})`}
                </button>
              )}
            </div>
            {historique.length === 0 ? (
              <p className="text-[13px] italic text-muted-foreground">Aucun événement.</p>
            ) : (
              <ol className="flex flex-col gap-3">
                {histVisible.map((h) => {
                  const d = (h.detail ?? {}) as Record<string, unknown>;
                  const detail = (d.erreur ?? d.manquants ?? d.motif) as string | undefined;
                  const echec = h.action === "contrat_echec" || h.action === "contrat_bloque" || h.action === "lien_echec";
                  return (
                    <li key={h.id} className="grid grid-cols-[10px_minmax(0,1fr)] gap-2.5 text-[13px]">
                      <span aria-hidden="true" className={cn("mt-1.5 size-2 rounded-full", echec ? "bg-avisdoc-coral" : "bg-avisdoc-teal")} />
                      <div className="min-w-0">
                        <div className={cn("font-semibold", echec ? "text-avisdoc-coral" : "text-avisdoc-ink")}>{ACTION_HISTORIQUE[h.action] ?? h.action}</div>
                        <div className="text-[12px] text-muted-foreground">
                          {new Date(h.at).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                          {h.acteur && ` · ${h.acteur}`}
                        </div>
                        {detail && <div className={cn("break-words text-[12px]", echec ? "text-avisdoc-coral" : "text-muted-foreground")}>{detail}</div>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </Card>
        </aside>
      </div>

      {controle && (
        <ControleModal piece={controle} ins={i} onClose={() => setControle(null)} onDone={() => { setControle(null); void charger(); }} />
      )}
      {action && <ActionModal action={action} onClose={() => setAction(null)} onConfirm={(m) => void confirmerAction(m)} />}
    </div>
  );
}
