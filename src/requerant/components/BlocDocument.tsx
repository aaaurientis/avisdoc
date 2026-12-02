// Un bloc par document du dossier : en-tête numéroté avec l'état de la pièce, les
// informations propres au document (champs passés en enfants), puis le fichier.
// Une fois le fichier déposé, les gros boutons laissent place à « Remplacer ».

import { useState, type ReactNode } from "react";
import { FileCheck2 } from "lucide-react";
import type { ReqPiece } from "../../admin/req/types";
import Uploader from "./Uploader";
import { EnTeteSection, Pastille } from "./Formulaire";

export function PastillePiece({ piece }: { piece?: ReqPiece }) {
  switch (piece?.etat) {
    case "validee": return <Pastille ton="ok">Validé</Pastille>;
    case "deposee": return <Pastille ton="ok">Déposé</Pastille>;
    case "refusee": return <Pastille ton="alerte">Refusé, à redéposer</Pastille>;
    case "expiree": return <Pastille ton="alerte">Expiré</Pastille>;
    default: return <Pastille ton="neutre">À déposer</Pastille>;
  }
}

export default function BlocDocument({
  numero, titre, sousTitre, piece, pastille, busy, bloque, detailFichier, children, onFile,
}: {
  numero: number;
  titre: string;
  sousTitre?: string;
  piece?: ReqPiece;
  /** Remplace la pastille calculée depuis la pièce. */
  pastille?: ReactNode;
  busy: boolean;
  /** Raison pour laquelle le fichier ne peut pas encore être envoyé (champ manquant…). */
  bloque?: string | null;
  /** Précision affichée à côté de « Fichier déposé » (ex. année, date). */
  detailFichier?: string;
  children?: ReactNode;
  onFile: (f: File) => void;
}) {
  const etat = piece?.etat;
  const enPlace = etat === "deposee" || etat === "validee";
  const [remplacer, setRemplacer] = useState(false);
  const montrerUploader = !enPlace || remplacer;

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
      <EnTeteSection numero={numero} titre={titre} sousTitre={sousTitre} pastille={pastille ?? <PastillePiece piece={piece} />} />

      {etat === "refusee" && piece?.motif && (
        <p className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-[12.5px] text-avisdoc-coral">Motif : {piece.motif}</p>
      )}

      {children && <div className="mt-4 flex flex-col gap-3">{children}</div>}

      <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
        <div className="text-[12px] font-semibold text-muted-foreground">
          Fichier <span className="font-normal">(photo ou PDF, 10 Mo max)</span>
        </div>
        {enPlace && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50/70 px-3.5 py-2.5 text-[13px]">
            <span className="flex items-center gap-2 font-semibold text-emerald-800">
              <FileCheck2 className="size-4 shrink-0" />
              Fichier {etat === "validee" ? "validé" : "déposé"}
              {detailFichier && <span className="font-normal text-emerald-900/70">· {detailFichier}</span>}
            </span>
            {etat !== "validee" && (
              <button type="button" onClick={() => setRemplacer((v) => !v)} className="text-[12.5px] font-semibold text-avisdoc-teal underline">
                {remplacer ? "Annuler" : "Remplacer"}
              </button>
            )}
          </div>
        )}
        {montrerUploader && etat !== "validee" && (
          bloque ? (
            <p className="rounded-xl bg-muted/60 px-3.5 py-2.5 text-[12.5px] text-muted-foreground">{bloque}</p>
          ) : (
            <Uploader
              label={enPlace ? "Remplacer" : "Déposer"}
              busy={busy}
              onFile={(f) => { setRemplacer(false); onFile(f); }}
            />
          )
        )}
      </div>
    </div>
  );
}
