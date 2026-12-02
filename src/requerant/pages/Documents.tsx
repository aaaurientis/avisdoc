// Onglet « Mes documents » : validité de l'assurance RCP et de l'attestation URSSAF, et dépôt
// d'une version à jour dès qu'un document expire (ou expire dans moins de 30 jours).
// La pièce d'identité n'y figure pas : elle n'est pas conservée après contrôle (RGPD).

import { AlertTriangle, Check, Clock } from "lucide-react";
import type { ReqPiece } from "../../admin/req/types";
import { PIECE_TYPE_LABEL } from "../../admin/req/types";
import { frDate } from "../../admin/lib/format";
import { cn } from "@/lib/utils";
import Uploader from "../components/Uploader";

const SEUIL = 30;
const joursAvant = (iso: string) => Math.round((new Date(`${iso}T12:00:00`).getTime() - Date.now()) / 86_400_000);

function Ligne({ type, piece, busy, onFile }: { type: "rcp" | "urssaf"; piece?: ReqPiece; busy: boolean; onFile: (f: File) => void }) {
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
          <div className="text-[14px] font-semibold text-avisdoc-ink">{PIECE_TYPE_LABEL[type]}</div>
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
        <div className="mt-3">
          <Uploader label="Déposer" busy={busy} onFile={onFile} />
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
  onDeposer: (type: "rcp" | "urssaf", f: File) => void;
}) {
  const derniere = (t: ReqPiece["type"]) => pieces.find((p) => p.type === t); // triées version desc
  const ordre = derniere("ordre");
  return (
    <div className="flex flex-col gap-3">
      <Ligne type="rcp" piece={derniere("rcp")} busy={busy} onFile={(f) => onDeposer("rcp", f)} />
      <Ligne type="urssaf" piece={derniere("urssaf")} busy={busy} onFile={(f) => onDeposer("urssaf", f)} />
      {ordre && ordre.etat === "validee" && (
        <div className="flex items-start gap-2 rounded-2xl border border-border bg-card p-4 shadow-soft">
          <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
          <div>
            <div className="text-[14px] font-semibold text-avisdoc-ink">{PIECE_TYPE_LABEL.ordre}</div>
            <div className="text-[13px] text-muted-foreground">
              Enregistrée{ordre.anneeInscription ? ` — inscription en ${ordre.anneeInscription}` : ""}
            </div>
          </div>
        </div>
      )}
      <p className="text-[12px] text-muted-foreground">
        Un e-mail vous prévient 30 jours avant l'expiration d'un document, puis s'il expire. La pièce d'identité n'est pas conservée après contrôle.
      </p>
    </div>
  );
}
