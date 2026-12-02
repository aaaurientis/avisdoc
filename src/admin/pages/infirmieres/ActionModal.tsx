// Transition d'inscription avec motif (suspendre / refuser / résilier) — partagée par la
// liste des requérants et la fiche.

import { useState } from "react";
import { Modal } from "../../components/ui";

export type ActionMotif = "suspendre" | "refuser" | "resilier";

const LABEL: Record<ActionMotif, string> = { suspendre: "Suspendre", refuser: "Refuser", resilier: "Résilier" };

export default function ActionModal({
  action,
  nom,
  onClose,
  onConfirm,
}: {
  action: ActionMotif;
  /** Le requérant concerné, nommé dans le titre (utile depuis la liste). */
  nom?: string;
  onClose: () => void;
  onConfirm: (motif: string) => void;
}) {
  const [motif, setMotif] = useState("");
  const label = LABEL[action];
  return (
    <Modal onClose={onClose} width={420}>
      <h2 className="font-display text-lg font-semibold text-avisdoc-ink">
        {label} l'inscription{nom ? ` de ${nom}` : ""}
      </h2>
      <p className="mt-1 text-[13px] text-muted-foreground">Un motif est obligatoire (tracé dans l'historique).</p>
      <textarea
        className="hub-input mt-3 w-full rounded-lg border border-border bg-card px-3 py-2 text-[13px] outline-none focus:border-avisdoc-teal"
        rows={3}
        placeholder="Motif…"
        value={motif}
        onChange={(e) => setMotif(e.target.value)}
        autoFocus
      />
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="hub-btn-outline rounded-full border-[1.5px] border-border px-4 py-2 text-[13px] font-bold text-avisdoc-ink">Annuler</button>
        <button type="button" disabled={!motif.trim()} onClick={() => onConfirm(motif.trim())} className="rounded-full bg-avisdoc-coral px-5 py-2 text-[13px] font-bold text-white disabled:opacity-40">{label}</button>
      </div>
    </Modal>
  );
}
