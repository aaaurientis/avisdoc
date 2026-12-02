// Onglet « Mes documents » : validité de l'assurance RCP, de l'attestation URSSAF et de
// l'attestation annuelle d'inscription à l'Ordre (31 décembre), et dépôt
// d'une version à jour dès qu'un document expire (ou expire dans moins de 30 jours).
// La pièce d'identité n'y figure pas : elle n'est pas conservée après contrôle (RGPD).

import { useState } from "react";
import { AlertTriangle, Check, Clock } from "lucide-react";
import type { ReqPiece } from "../../admin/req/types";
import { PIECE_TYPE_LABEL } from "../../admin/req/types";
import { frDate } from "../../admin/lib/format";
import { cn } from "@/lib/utils";
import Uploader from "../components/Uploader";
import { Champ, Select, inputCls } from "../components/Formulaire";
import { anneesOrdre } from "../../../supabase/functions/_shared/ordre";
import { finUrssaf, problemeDateUrssaf } from "../../../supabase/functions/_shared/urssaf";

type Extra = { anneeInscription?: number; dateAttestation?: string };

type TypeSuivi = "rcp" | "urssaf" | "ordre";

const SEUIL = 30;
const joursAvant = (iso: string) => Math.round((new Date(`${iso}T12:00:00`).getTime() - Date.now()) / 86_400_000);

function Ligne({ type, piece, busy, onFile }: {
  type: TypeSuivi;
  piece?: ReqPiece;
  busy: boolean;
  onFile: (f: File, extra: Extra) => void;
}) {
  const ordre = type === "ordre";
  const urssaf = type === "urssaf";
  const [dateUrssaf, setDateUrssaf] = useState("");
  const pbUrssaf = urssaf ? problemeDateUrssaf(dateUrssaf) : null;
  // Renouvellement de l'Ordre : par défaut l'année qui suit celle de la dernière attestation.
  const [annee, setAnnee] = useState(() => {
    const choix = anneesOrdre();
    const suivante = (piece?.anneeInscription ?? 0) + 1;
    return choix.includes(suivante) ? suivante : choix[1];
  });
  const j = piece?.dateFin ? joursAvant(piece.dateFin) : null;
  const expiree = piece?.etat === "expiree" || (j != null && j < 0);
  const bientot = !expiree && piece?.etat === "validee" && j != null && j <= SEUIL;
  const enAttente = piece?.etat === "deposee";
  const refusee = piece?.etat === "refusee";
  const manquante = !piece || piece.etat === "remplacee";
  const aDeposer = expiree || bientot || refusee || manquante;

  return (
    <div className={cn("rounded-2xl border bg-card p-4 shadow-soft", expiree || refusee ? "border-rose-200" : bientot ? "border-amber-200" : "border-border")}>
      <div className="flex items-start gap-2">
        {expiree || refusee ? (
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-avisdoc-coral" />
        ) : enAttente || bientot ? (
          <Clock className="mt-0.5 size-4 shrink-0 text-amber-600" />
        ) : (
          <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
        )}
        <div className="flex-1">
          <div className="text-[14px] font-semibold text-avisdoc-ink">
            {PIECE_TYPE_LABEL[type]}
            {ordre && piece?.anneeInscription && !manquante ? <span className="font-normal text-muted-foreground"> · {piece.anneeInscription}</span> : null}
          </div>
          <div className={cn("text-[13px]", expiree || refusee ? "text-avisdoc-coral" : bientot ? "text-amber-700" : "text-muted-foreground")}>
            {manquante
              ? "À déposer"
              : refusee
                ? `Refusée${piece?.motif ? ` — ${piece.motif}` : ""} : à redéposer`
                : enAttente
                  ? "Déposée, en cours de vérification par l'équipe"
                  : expiree
                    ? `Expirée${piece?.dateFin ? ` le ${frDate(piece.dateFin)}` : ""} : déposez une version à jour`
                    : bientot
                      ? `Expire le ${frDate(piece!.dateFin!)} (dans ${j} jour${j! > 1 ? "s" : ""}) : déposez la nouvelle`
                      : piece?.dateFin
                        ? `Valide jusqu'au ${frDate(piece.dateFin)}`
                        : "Validée"}
          </div>
        </div>
      </div>
      {aDeposer && (
        <div className="mt-3 flex flex-col gap-2">
          {ordre && (
            <Champ label="Année de l'attestation" className="max-w-[220px]">
              <Select value={annee} onChange={(v) => setAnnee(Number(v))} options={anneesOrdre().map((a) => ({ value: a, label: String(a) }))} />
            </Champ>
          )}
          {urssaf && (
            <Champ label="Date de la nouvelle attestation (mise à jour)" className="max-w-[260px]">
              <input type="date" className={inputCls} max={new Date().toISOString().slice(0, 10)} value={dateUrssaf} onChange={(e) => setDateUrssaf(e.target.value)} />
            </Champ>
          )}
          {urssaf && dateUrssaf && !pbUrssaf && (
            <p className="text-[12px] text-muted-foreground">Valable jusqu'au {frDate(finUrssaf(dateUrssaf))}.</p>
          )}
          {pbUrssaf ? (
            <p className="rounded-xl bg-muted/60 px-3.5 py-2.5 text-[12.5px] text-muted-foreground">{pbUrssaf}</p>
          ) : (
            <Uploader
              label="Déposer"
              busy={busy}
              onFile={(f) => onFile(f, ordre ? { anneeInscription: annee } : urssaf ? { dateAttestation: dateUrssaf } : {})}
            />
          )}
        </div>
      )}
    </div>
  );
}

export default function Documents({
  pieces,
  busy,
  onDeposer,
}: {
  pieces: ReqPiece[];
  busy: boolean;
  onDeposer: (type: TypeSuivi, f: File, extra: Extra) => void;
}) {
  const derniere = (t: ReqPiece["type"]) => pieces.find((p) => p.type === t); // triées version desc
  return (
    <div className="flex flex-col gap-3">
      {(["rcp", "urssaf", "ordre"] as const).map((t) => {
        const piece = derniere(t);
        return (
          <Ligne
            key={`${t}-${piece?.id ?? "aucune"}`}
            type={t}
            piece={piece}
            busy={busy}
            onFile={(f, extra) => onDeposer(t, f, extra)}
          />
        );
      })}
      <p className="text-[12px] text-muted-foreground">
        Un e-mail vous prévient 30 jours avant l'expiration d'un document, puis s'il expire. La pièce d'identité n'est pas conservée après contrôle.
      </p>
    </div>
  );
}
