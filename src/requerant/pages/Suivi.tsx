import { useCallback, useEffect, useState } from "react";
import { Check, Circle, Clock, ExternalLink, FileSignature, LogOut, Send } from "lucide-react";
import { toast } from "sonner";
import AvisdocLogo from "@/components/AvisdocLogo";
import { portalRepo, type MonDossier } from "../lib/repo";
import type { PieceType, ReqInscription, ReqPiece } from "../../admin/req/types";
import { PIECE_TYPE_LABEL } from "../../admin/req/types";
import { formationEnLigne } from "../../../supabase/functions/_shared/formation-contenu";
import { anneesOrdre } from "../../../supabase/functions/_shared/ordre";
import { cn } from "@/lib/utils";
import InfosForm from "./InfosForm";
import Uploader from "../components/Uploader";
import RcpForm from "./RcpForm";
import { Champ, Pastille, Select, inputCls } from "../components/Formulaire";
import BlocDocument, { PastillePiece } from "../components/BlocDocument";
import { frDate } from "../lib/dates";
import { finUrssaf, problemeDateUrssaf } from "../../../supabase/functions/_shared/urssaf";
import Formation from "./Formation";
import Quiz from "./Quiz";
import Supports from "./Supports";
import Journees from "./Journees";
import Documents from "./Documents";
import { nbDocumentsAActualiser } from "../lib/documents";

// Parcours : constitution du dossier (4 documents + infos + RCP) →
// soumission → validation par l'équipe → contrat → actif.
const ETAPES = ["Dossier", "Formation", "Quiz", "Contrat", "Actif"];
const APP_TELEEXPERTISE = "https://app.avisdoc.fr";

type Onglet = "inscription" | "journees" | "documents" | "supports";
const ONGLET_LABEL: Record<Onglet, string> = { inscription: "Inscription", journees: "Mes journées", documents: "Mes documents", supports: "Supports" };

/** Étapes faites : dossier validé, formation, quiz, contrat signé, inscription active. */
function etapesFaites(i: ReqInscription): boolean[] {
  const actif = i.etat === "active" || i.etat === "suspendue";
  const dossier = actif || ["pret_a_signer", "contrat_envoye"].includes(i.etat);
  const formation = actif || !!i.formationTermineeLe || !formationEnLigne();
  const quiz = actif || !!i.quizReussiLe;
  return [dossier, formation, quiz, actif, i.etat === "active"];
}
const DOCS: PieceType[] = ["identite", "rcp", "urssaf", "ordre"];
const ANNEE_EN_COURS = new Date().getFullYear();

/** Champs propres à certains documents, gardés le temps de choisir le fichier. */
function AnneeOrdre({ valeur, onChange }: { valeur: number; onChange: (a: number) => void }) {
  return (
    <Champ label="Année de l'attestation" className="max-w-[220px]">
      <Select value={valeur} onChange={(v) => onChange(Number(v))} options={anneesOrdre().map((a) => ({ value: a, label: String(a) }))} />
    </Champ>
  );
}

export default function Suivi({ onDeconnexion }: { onDeconnexion: () => void }) {
  const [dossier, setDossier] = useState<MonDossier | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [onglet, setOnglet] = useState<Onglet | null>(null);
  // Bulle de l'onglet « Mes journées » : nombre de journées à venir (aujourd'hui compris).
  const [nbJourneesAVenir, setNbJourneesAVenir] = useState<number | null>(null);
  // Champs saisis avec le fichier : date de l'attestation URSSAF, année de l'attestation Ordre.
  const [dateUrssaf, setDateUrssaf] = useState("");
  const [anneeOrdre, setAnneeOrdre] = useState(ANNEE_EN_COURS);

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

  // Journées à venir (pour la bulle de l'onglet), dès que l'onglet est proposé.
  const etatIns = dossier?.inscription.etat;
  const avecJournees = !!etatIns && !["invitee", "a_completer", "refusee", "resiliee", "abandonnee"].includes(etatIns);
  useEffect(() => {
    if (!avecJournees) return;
    let annule = false;
    portalRepo
      .journees()
      .then((d) => { if (!annule) setNbJourneesAVenir(d.journees.filter((j) => j.date >= d.aujourdhui).length); })
      .catch(() => undefined);
    return () => { annule = true; };
  }, [avecJournees]);

  const envoyer = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      toast.success("Document envoyé.");
      await recharger();
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error && e.message ? `L'envoi a échoué : ${e.message}` : "L'envoi a échoué.");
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
  // Supports : dès l'inscription (sauf dossier clos), pour préparer les journées.
  const ongletsVisibles: Onglet[] = terminal ? ["inscription"] : enConstitution ? ["inscription", "supports"] : ["inscription", "journees", "documents", "supports"];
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

      {ongletsVisibles.length > 1 && (() => {
        const bulle: Partial<Record<Onglet, { n: number; titre: string }>> = {
          journees: { n: nbJourneesAVenir ?? 0, titre: "journée(s) à venir" },
          documents: { n: nbDocumentsAActualiser(pieces), titre: "document(s) à actualiser" },
        };
        return (
        <div className="mt-5 flex gap-1 overflow-x-auto rounded-full border border-border bg-card p-1 text-[13px] font-semibold">
          {ongletsVisibles.map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => setOnglet(o)}
              className={cn("flex-1 whitespace-nowrap rounded-full px-3 py-2 transition-colors", ongletActif === o ? "bg-avisdoc-ink text-white" : "text-muted-foreground hover:text-avisdoc-ink")}
            >
              <span className="inline-flex items-center justify-center gap-1.5">
                {ONGLET_LABEL[o]}
                {(bulle[o]?.n ?? 0) > 0 && (
                  <span
                    title={`${bulle[o]!.n} ${bulle[o]!.titre}`}
                    className={cn(
                      "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] font-bold leading-none",
                      o === "documents" ? "bg-avisdoc-coral text-white" : ongletActif === o ? "bg-white text-avisdoc-ink" : "bg-avisdoc-teal text-white",
                    )}
                  >
                    {bulle[o]!.n}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
        );
      })()}

      {ongletActif === "journees" && <div className="mt-6"><Journees /></div>}

      {ongletActif === "supports" && <div className="mt-6"><Supports /></div>}

      {ongletActif === "documents" && (
        <div className="mt-6">
          {i.etat === "suspendue" && (
            <div className="mb-4 rounded-2xl bg-amber-50 p-4 text-[14px] text-amber-800">
              Inscription suspendue — déposez le document concerné ci-dessous.
              {i.motif && <div className="mt-1 text-[13px] opacity-80">Motif : {i.motif}</div>}
            </div>
          )}
          {i.etat === "suspendue" && <div className="mb-4"><RcpForm i={i} onSaved={() => void recharger()} /></div>}
          <Documents pieces={pieces} busy={busy} onDeposer={(t, f, extra) => void envoyer(() => portalRepo.deposerPiece(t, f, extra))} />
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
              {/* Le motif d'un refus ou d'une clôture est interne à l'équipe : seul celui d'une suspension est montré. */}
              {i.etat === "suspendue" && i.motif && <div className="mt-1 text-[13px] opacity-80">Motif : {i.motif}</div>}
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

              <BlocDocument
                numero={2}
                titre="Pièce d'identité"
                sousTitre="Carte d'identité ou passeport en cours de validité. Détruite dès qu'elle a été contrôlée (RGPD)."
                piece={derniere("identite")}
                busy={busy}
                bloque={(i.rpps || "").trim() ? null : "Renseignez d'abord votre n° RPPS dans « Vos informations »."}
                onFile={(f) => void envoyer(() => portalRepo.deposerIdentite((i.rpps || "").trim(), f))}
              />

              <BlocDocument
                numero={3}
                titre="Assurance responsabilité civile (RCP)"
                sousTitre="Recopiez les informations de votre attestation d'assurance, puis joignez-la."
                piece={derniere("rcp")}
                pastille={rcpOk && docDepose("rcp") ? <PastillePiece piece={derniere("rcp")} /> : <Pastille ton="neutre">À compléter</Pastille>}
                busy={busy}
                onFile={(f) => void envoyer(() => portalRepo.deposerPiece("rcp", f))}
              >
                <RcpForm i={i} integre onSaved={() => void recharger()} />
              </BlocDocument>

              <BlocDocument
                numero={4}
                titre="Attestation URSSAF"
                sousTitre="Attestation de vigilance à télécharger sur urssaf.fr. Valable 6 mois à partir de sa date."
                piece={derniere("urssaf")}
                busy={busy}
                bloque={problemeDateUrssaf(dateUrssaf)}
                detailFichier={derniere("urssaf")?.dateEmission ? `du ${frDate(derniere("urssaf")!.dateEmission!)}` : undefined}
                onFile={(f) => void envoyer(() => portalRepo.deposerPiece("urssaf", f, { dateAttestation: dateUrssaf }))}
              >
                <Champ label="Date de l'attestation (mise à jour)" className="max-w-[260px]">
                  <input type="date" className={inputCls} max={new Date().toISOString().slice(0, 10)} value={dateUrssaf} onChange={(e) => setDateUrssaf(e.target.value)} />
                </Champ>
                {dateUrssaf && !problemeDateUrssaf(dateUrssaf) && (
                  <p className="-mt-1 text-[12px] text-muted-foreground">Valable jusqu'au {frDate(finUrssaf(dateUrssaf))}.</p>
                )}
              </BlocDocument>

              <BlocDocument
                numero={5}
                titre="Attestation d'inscription à l'Ordre"
                sousTitre="L'attestation de l'année, renouvelée chaque année avec votre cotisation (téléchargeable depuis votre espace Ordre). Valable jusqu'au 31 décembre."
                piece={derniere("ordre")}
                busy={busy}
                detailFichier={derniere("ordre")?.anneeInscription ? `année ${derniere("ordre")!.anneeInscription}` : undefined}
                onFile={(f) => void envoyer(() => portalRepo.deposerPiece("ordre", f, { anneeInscription: anneeOrdre }))}
              >
                <AnneeOrdre valeur={anneeOrdre} onChange={setAnneeOrdre} />
              </BlocDocument>

              {/* Récapitulatif avant soumission */}
              <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
                <div className="font-display text-[15px] font-semibold text-avisdoc-ink">Avant de soumettre</div>
                <ul className="mt-2 flex flex-col gap-1.5 text-[13.5px]">
                  {[
                    { ok: !!i.infosCompletes, label: "Vos informations enregistrées" },
                    { ok: docDepose("identite"), label: "Pièce d'identité déposée" },
                    { ok: rcpOk && docDepose("rcp"), label: "Assurance RCP : informations enregistrées et attestation déposée" },
                    { ok: docDepose("urssaf"), label: "Attestation URSSAF déposée" },
                    { ok: docDepose("ordre"), label: "Attestation d'inscription à l'Ordre déposée" },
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
