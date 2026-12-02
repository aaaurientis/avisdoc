import { useCallback, useEffect, useState } from "react";
import { Check, Circle, Clock, ExternalLink, FileSignature, LogOut, Send } from "lucide-react";
import { toast } from "sonner";
import AvisdocLogo from "@/components/AvisdocLogo";
import { portalRepo, type MonDossier } from "../lib/repo";
import type { PieceType, ReqInscription, ReqPiece } from "../../admin/req/types";
import { PIECE_TYPE_LABEL } from "../../admin/req/types";
import { formationEnLigne } from "../../../supabase/functions/_shared/formation-contenu";
import { cn } from "@/lib/utils";
import InfosForm from "./InfosForm";
import Uploader from "../components/Uploader";
import RcpForm from "./RcpForm";
import { Champ, EnTeteSection, inputCls } from "../components/Formulaire";
import Formation from "./Formation";
import Quiz from "./Quiz";
import Journees from "./Journees";
import Documents from "./Documents";

// Parcours : constitution du dossier (4 documents + infos + RCP) →
// soumission → validation par l'équipe → contrat → actif.
const ETAPES = ["Dossier", "Formation", "Quiz", "Contrat", "Actif"];
const APP_TELEEXPERTISE = "https://app.avisdoc.fr";

type Onglet = "inscription" | "journees" | "documents";
const ONGLET_LABEL: Record<Onglet, string> = { inscription: "Inscription", journees: "Mes journées", documents: "Mes documents" };

/** Étapes faites : dossier validé, formation, quiz, contrat signé, inscription active. */
function etapesFaites(i: ReqInscription): boolean[] {
  const actif = i.etat === "active" || i.etat === "suspendue";
  const dossier = actif || ["pret_a_signer", "contrat_envoye"].includes(i.etat);
  const formation = actif || !!i.formationTermineeLe || !formationEnLigne();
  const quiz = actif || !!i.quizReussiLe;
  return [dossier, formation, quiz, actif, i.etat === "active"];
}
const DOCS: PieceType[] = ["identite", "rcp", "urssaf", "ordre"];
const ANNEE_MAX = new Date().getFullYear();
const anneeValide = (s: string) => { const n = Number(s); return Number.isInteger(n) && n >= 1950 && n <= ANNEE_MAX; };

// Une ligne par document : statut clair + dépôt quand c'est au requérant d'agir.
function DocLigne({ type, piece, busy, onFile }: {
  type: PieceType;
  piece?: ReqPiece;
  busy: boolean;
  onFile: (f: File, anneeInscription?: number) => void;
}) {
  const etat = piece?.etat;
  // Preuve d'inscription à l'Ordre : l'année est demandée avant le dépôt du fichier.
  const [annee, setAnnee] = useState(piece?.anneeInscription ? String(piece.anneeInscription) : "");
  const ordre = type === "ordre";
  if (etat === "validee") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13.5px] font-semibold text-emerald-700">
        <Check className="size-4 shrink-0" /> {PIECE_TYPE_LABEL[type]} — validée
        {ordre && piece?.anneeInscription ? <span className="font-normal">(inscription en {piece.anneeInscription})</span> : null}
      </div>
    );
  }
  const refus = etat === "refusee";
  const expiree = etat === "expiree";
  const depose = etat === "deposee";
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-2 text-[13.5px] font-semibold text-avisdoc-ink">
        {depose && <Check className="size-4 shrink-0 text-emerald-600" />}
        {PIECE_TYPE_LABEL[type]}
        {refus && <span className="text-avisdoc-coral"> — refusée, à redéposer</span>}
        {expiree && <span className="text-avisdoc-coral"> — expirée, à renouveler</span>}
        {depose && (
          <span className="text-[12px] font-normal text-muted-foreground">
            — déposé{ordre && piece?.anneeInscription ? ` (inscription en ${piece.anneeInscription})` : ""}
          </span>
        )}
      </div>
      {refus && piece?.motif && <div className="text-[12px] text-avisdoc-coral">{piece.motif}</div>}
      {ordre && (
        <Champ label="Année d'inscription à l'Ordre" vide={!!annee && !anneeValide(annee)} className="max-w-[220px]">
          <input
            className={inputCls}
            type="number"
            inputMode="numeric"
            min={1950}
            max={ANNEE_MAX}
            placeholder={`ex. ${ANNEE_MAX - 5}`}
            value={annee}
            onChange={(e) => setAnnee(e.target.value)}
          />
        </Champ>
      )}
      {ordre && !anneeValide(annee) ? (
        <p className="text-[12px] text-muted-foreground">Indiquez l'année d'inscription pour pouvoir déposer la pièce.</p>
      ) : (
        <Uploader
          label={refus || expiree || depose ? "Remplacer" : "Déposer"}
          busy={busy}
          onFile={(f) => onFile(f, ordre ? Number(annee) : undefined)}
        />
      )}
    </div>
  );
}

export default function Suivi({ onDeconnexion }: { onDeconnexion: () => void }) {
  const [dossier, setDossier] = useState<MonDossier | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [onglet, setOnglet] = useState<Onglet | null>(null);

  const recharger = useCallback(async () => {
    try {
      setDossier(await portalRepo.monDossier());
    } catch (e) {
      console.error(e);
      toast.error("Impossible de charger votre dossier.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void recharger();
  }, [recharger]);

  const envoyer = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      toast.success("Document envoyé.");
      await recharger();
    } catch (e) {
      console.error(e);
      toast.error("L'envoi a échoué.");
    } finally {
      setBusy(false);
    }
  };

  const soumettre = async () => {
    setBusy(true);
    try {
      await portalRepo.soumettre();
      toast.success("Dossier soumis !");
      await recharger();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "La soumission a échoué.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="size-8 animate-spin rounded-full border-[3px] border-border border-t-avisdoc-teal" />
      </div>
    );
  }

  if (!dossier) {
    return (
      <div className="mx-auto max-w-md px-6 py-16 text-center">
        <AvisdocLogo className="mx-auto mb-6 h-12 w-auto" />
        <p className="text-[15px] text-muted-foreground">
          Aucun dossier n'est encore rattaché à votre compte. Ouvrez le lien reçu
          par e-mail, ou contactez l'équipe AvisDoc.
        </p>
        <button type="button" onClick={onDeconnexion} className="mt-6 text-[13px] font-semibold text-avisdoc-teal underline">
          Se déconnecter
        </button>
      </div>
    );
  }

  const { inscription: i, pieces, contrats } = dossier;
  const contratCourant = contrats.find((c) => c.statut === "envoye") ?? contrats[0];
  const terminal = ["refusee", "resiliee", "abandonnee"].includes(i.etat);
  const derniere = (t: PieceType) => pieces.find((p) => p.type === t); // triées version desc

  const docDepose = (t: PieceType) => { const p = derniere(t); return !!p && p.etat !== "remplacee"; };
  const enConstitution = !terminal && (i.etat === "invitee" || i.etat === "a_completer");
  const enValidation = ["identite_a_controler", "identite_verifiee", "pieces_a_valider"].includes(i.etat);
  const rcpOk = !!(i.rcpAssureur && i.rcpPolice && i.rcpDateFin);
  const docsOk = DOCS.every(docDepose);
  const pretASoumettre = !!i.infosCompletes && rcpOk && docsOk;
  const actif = i.etat === "active";
  // Formation et quiz : dès le dossier soumis (en parallèle de la vérification par l'équipe).
  const avecFormation = !terminal && !enConstitution;
  const etapes = etapesFaites(i);
  const courante = etapes.findIndex((f) => !f);
  const ongletsVisibles: Onglet[] = enConstitution || terminal ? ["inscription"] : ["inscription", "journees", "documents"];
  const ongletActif = ongletsVisibles.includes(onglet ?? "inscription")
    ? (onglet ?? (i.etat === "suspendue" ? "documents" : actif ? "journees" : "inscription"))
    : "inscription";

  return (
    <div className="mx-auto w-full max-w-xl px-5 py-8">
      <div className="flex items-start justify-between gap-3">
        <AvisdocLogo className="h-11 w-auto" />
        <div className="flex items-center gap-1">
          {actif && (
            <a
              href={APP_TELEEXPERTISE}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-avisdoc-teal px-4 py-2 text-[13px] font-bold text-white"
            >
              <ExternalLink className="size-3.5" /> Téléexpertise
            </a>
          )}
          <button type="button" onClick={onDeconnexion} title="Se déconnecter" className="rounded-lg p-2 text-muted-foreground transition-colors hover:text-avisdoc-ink">
            <LogOut className="size-5" />
          </button>
        </div>
      </div>
      <div className="mt-5">
        <div className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Mon espace requérant</div>
        <h1 className="font-display text-xl font-semibold text-avisdoc-ink">{i.prenom} {i.nom}</h1>
      </div>

      {ongletsVisibles.length > 1 && (
        <div className="mt-5 flex gap-1 rounded-full border border-border bg-card p-1 text-[13px] font-semibold">
          {ongletsVisibles.map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => setOnglet(o)}
              className={cn("flex-1 rounded-full px-3 py-2 transition-colors", ongletActif === o ? "bg-avisdoc-ink text-white" : "text-muted-foreground hover:text-avisdoc-ink")}
            >
              {ONGLET_LABEL[o]}
            </button>
          ))}
        </div>
      )}

      {ongletActif === "journees" && <div className="mt-6"><Journees /></div>}

      {ongletActif === "documents" && (
        <div className="mt-6">
          {i.etat === "suspendue" && (
            <div className="mb-4 rounded-2xl bg-amber-50 p-4 text-[14px] text-amber-800">
              Inscription suspendue — déposez le document concerné ci-dessous.
              {i.motif && <div className="mt-1 text-[13px] opacity-80">Motif : {i.motif}</div>}
            </div>
          )}
          {i.etat === "suspendue" && <div className="mb-4"><RcpForm i={i} onSaved={() => void recharger()} /></div>}
          <Documents pieces={pieces} busy={busy} onDeposer={(t, f) => void envoyer(() => portalRepo.deposerPiece(t, f))} />
        </div>
      )}

      {ongletActif === "inscription" && (
        <>
          {/* Fil des étapes */}
          <div className="mt-6 flex items-center">
            {ETAPES.map((e, idx) => {
              const fait = etapes[idx];
              const enCours = idx === courante;
              return (
                <div key={e} className="flex flex-1 flex-col items-center">
                  <div className="flex w-full items-center">
                    <div className={cn("h-0.5 flex-1", idx === 0 ? "opacity-0" : fait || enCours ? "bg-avisdoc-teal" : "bg-border")} />
                    <div className={cn("flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold", fait ? "bg-avisdoc-teal text-white" : enCours ? "border-2 border-avisdoc-teal text-avisdoc-teal" : "border-2 border-border text-muted-foreground")}>
                      {fait ? <Check className="size-3.5" /> : idx + 1}
                    </div>
                    <div className={cn("h-0.5 flex-1", idx === ETAPES.length - 1 ? "opacity-0" : fait ? "bg-avisdoc-teal" : "bg-border")} />
                  </div>
                  <span className={cn("mt-1 text-[11px] font-semibold", enCours || fait ? "text-avisdoc-ink" : "text-muted-foreground")}>{e}</span>
                </div>
              );
            })}
          </div>

          {(terminal || i.etat === "suspendue") && (
            <div className={cn("mt-6 rounded-2xl p-4 text-[14px]", i.etat === "suspendue" ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-800")}>
              {i.etat === "suspendue" ? "Inscription suspendue — mettez à jour la pièce concernée ci-dessous." : "Inscription clôturée."}
              {i.motif && <div className="mt-1 text-[13px] opacity-80">Motif : {i.motif}</div>}
            </div>
          )}

          {/* CONSTITUTION : infos + RCP + 3 documents + soumission */}
          {enConstitution && (
            <div className="mt-6 flex flex-col gap-4">
              {i.etat === "a_completer" && (
                <div className="rounded-2xl bg-amber-50 p-4 text-[14px] text-amber-800">
                  Une pièce n'a pas été validée. Corrigez ce qui est indiqué ci-dessous, puis soumettez à nouveau votre dossier.
                </div>
              )}

              <InfosForm i={i} onSaved={() => void recharger()} />
              <RcpForm i={i} onSaved={() => void recharger()} />

              <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
                <EnTeteSection
                  numero={3}
                  titre="Vos 4 documents"
                  sousTitre="Photo ou PDF, 10 Mo max. Chaque document est envoyé dès que vous le choisissez. La pièce d'identité est détruite après contrôle."
                  etat={docsOk ? "enregistre" : "vide"}
                />
                <div className="mt-4 flex flex-col gap-3">
                  <DocLigne
                    type="identite"
                    piece={derniere("identite")}
                    busy={busy}
                    onFile={(f) => {
                      const r = (i.rpps || "").trim();
                      if (!r) { toast.error("Renseignez d'abord votre RPPS dans « Vos informations »."); return; }
                      void envoyer(() => portalRepo.deposerIdentite(r, f));
                    }}
                  />
                  <DocLigne type="rcp" piece={derniere("rcp")} busy={busy} onFile={(f) => void envoyer(() => portalRepo.deposerPiece("rcp", f))} />
                  <DocLigne type="urssaf" piece={derniere("urssaf")} busy={busy} onFile={(f) => void envoyer(() => portalRepo.deposerPiece("urssaf", f))} />
                  <DocLigne
                    key={`ordre-${derniere("ordre")?.id ?? "aucune"}`}
                    type="ordre"
                    piece={derniere("ordre")}
                    busy={busy}
                    onFile={(f, annee) => void envoyer(() => portalRepo.deposerPiece("ordre", f, annee))}
                  />
                </div>
              </div>

              {/* Récapitulatif avant soumission */}
              <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
                <div className="font-display text-[15px] font-semibold text-avisdoc-ink">Avant de soumettre</div>
                <ul className="mt-2 flex flex-col gap-1.5 text-[13.5px]">
                  {[
                    { ok: !!i.infosCompletes, label: "Vos informations enregistrées" },
                    { ok: rcpOk, label: "Assurance RCP enregistrée" },
                    ...DOCS.map((t) => ({ ok: docDepose(t), label: `${PIECE_TYPE_LABEL[t]} déposée` })),
                  ].map((c) => (
                    <li key={c.label} className={cn("flex items-center gap-2", c.ok ? "text-emerald-700" : "text-muted-foreground")}>
                      {c.ok ? <Check className="size-4 shrink-0" /> : <Circle className="size-4 shrink-0" />}
                      {c.label}
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => void soumettre()}
                disabled={busy || !pretASoumettre}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-avisdoc-ink px-6 py-3.5 text-[15px] font-bold text-white transition-colors disabled:opacity-40"
              >
                <Send className="size-4" /> Soumettre mon dossier
              </button>
              {!pretASoumettre && (
                <p className="-mt-1 text-center text-[12.5px] text-muted-foreground">
                  Le bouton s'active quand tous les points ci-dessus sont cochés.
                </p>
              )}
            </div>
          )}

          {/* EN COURS DE VALIDATION */}
          {enValidation && (
            <div className="mt-6 rounded-2xl border border-border bg-card p-5 text-center shadow-soft">
              <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-sky-50 text-sky-600">
                <Clock className="size-6" />
              </div>
              <h2 className="font-display text-lg font-semibold text-avisdoc-ink">Dossier en cours de validation</h2>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">
                Votre dossier a bien été soumis. L'équipe AvisDoc vérifie vos documents et vous préviendra dès qu'il sera validé.
              </p>
            </div>
          )}

          {/* CONTRAT */}
          {i.etat === "pret_a_signer" && (
            <div className="mt-6 rounded-2xl border border-border bg-card p-5 text-center shadow-soft">
              <h2 className="font-display text-lg font-semibold text-avisdoc-ink">Dossier validé</h2>
              <p className="mt-1.5 text-[14px] text-muted-foreground">Votre dossier est complet et validé. La signature de votre convention arrive très bientôt.</p>
            </div>
          )}
          {i.etat === "contrat_envoye" && (
            <div className="mt-6 rounded-2xl border border-border bg-card p-5 shadow-soft">
              <div className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Dernière étape</div>
              <p className="mt-1 text-[15px] text-avisdoc-ink">Signez votre convention.</p>
              <div className="mt-4">
                {contratCourant?.signUrl ? (
                  <a href={contratCourant.signUrl} target="_blank" rel="noopener noreferrer" className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-avisdoc-teal px-5 py-3 text-[15px] font-bold text-white transition-colors">
                    <FileSignature className="size-4" /> Signer ma convention
                  </a>
                ) : (
                  <p className="text-[13px] text-muted-foreground">Le lien de signature vous a été envoyé par e-mail. Pensez à vérifier vos spams.</p>
                )}
              </div>
            </div>
          )}
          {i.etat === "active" && (
            <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center text-emerald-700">
              <Check className="mx-auto mb-2 size-7" />
              <h2 className="font-display text-lg font-semibold">Inscription active</h2>
              <p className="mt-1 text-[14px]">Merci de votre confiance !</p>
            </div>
          )}


          {avecFormation && (
            <div className="mt-6 flex flex-col gap-4">
              <Formation i={i} onChange={() => void recharger()} />
              <Quiz i={i} onChange={() => void recharger()} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
