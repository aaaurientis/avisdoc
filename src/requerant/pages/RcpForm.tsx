// Formulaire « Assurance RCP » : le requérant saisit assureur, n° de police et
// date de fin de validité — requis pour pouvoir soumettre le dossier.
// « integre » : rendu sans cadre, à l'intérieur du bloc « Assurance RCP » du dossier.

import { useState } from "react";
import { toast } from "sonner";
import { portalRepo } from "../lib/repo";
import type { ReqInscription } from "../../admin/req/types";
import { BarreEnregistrement, Champ, EnTeteSection, ResumeEnregistre, inputCls } from "../components/Formulaire";
import { frDate } from "../lib/dates";

export default function RcpForm({ i, onSaved, integre = false }: { i: ReqInscription; onSaved: () => void; integre?: boolean }) {
  const [assureur, setAssureur] = useState(i.rcpAssureur ?? "");
  const [police, setPolice] = useState(i.rcpPolice ?? "");
  const [dateFin, setDateFin] = useState(i.rcpDateFin ?? "");
  const [busy, setBusy] = useState(false);
  const complet = !!(i.rcpAssureur && i.rcpPolice && i.rcpDateFin);
  const [ouvert, setOuvert] = useState(!complet);

  const modifie =
    assureur.trim() !== (i.rcpAssureur ?? "") || police.trim() !== (i.rcpPolice ?? "") || dateFin !== (i.rcpDateFin ?? "");
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const manquants = [
    !assureur.trim() && "assureur",
    !police.trim() && "n° de police",
    !dateFin && "date de fin de validité",
  ].filter(Boolean) as string[];
  const expiree = !!dateFin && dateFin < aujourdhui;

  const annuler = () => {
    setAssureur(i.rcpAssureur ?? ""); setPolice(i.rcpPolice ?? ""); setDateFin(i.rcpDateFin ?? "");
    if (complet) setOuvert(false);
  };

  const enregistrer = async () => {
    setBusy(true);
    try {
      await portalRepo.enregistrerRcp({ assureur: assureur.trim(), police: police.trim(), dateFin });
      toast.success("Votre assurance RCP est enregistrée.");
      setOuvert(false);
      onSaved();
    } catch (e) {
      console.error(e);
      toast.error("L'enregistrement a échoué. Vos saisies sont conservées, réessayez.");
    } finally {
      setBusy(false);
    }
  };

  if (complet && !ouvert && integre) {
    return (
      <div className="flex items-start justify-between gap-3 rounded-xl bg-emerald-50/70 px-3.5 py-2.5 text-[13px]">
        <div className="flex flex-col text-emerald-900/80">
          <span className="font-semibold text-emerald-800">{i.rcpAssureur} · police n° {i.rcpPolice}</span>
          <span>Valable jusqu'au {frDate(i.rcpDateFin)}</span>
        </div>
        <button type="button" onClick={() => setOuvert(true)} className="text-[12.5px] font-semibold text-avisdoc-teal underline">
          Modifier
        </button>
      </div>
    );
  }

  if (complet && !ouvert) {
    return (
      <ResumeEnregistre
        numero={2}
        titre="Assurance RCP"
        onModifier={() => setOuvert(true)}
        lignes={[`${i.rcpAssureur} · police n° ${i.rcpPolice}`, `Valable jusqu'au ${frDate(i.rcpDateFin)}`]}
      />
    );
  }

  const champs = (
      <div className={integre ? "flex flex-col gap-3" : "mt-4 flex flex-col gap-3"}>
        <Champ label="Assureur">
          <input className={inputCls} placeholder="ex. MACSF, Allianz…" value={assureur} onChange={(e) => setAssureur(e.target.value)} />
        </Champ>
        <Champ label="N° de police d'assurance">
          <input className={inputCls} value={police} onChange={(e) => setPolice(e.target.value)} />
        </Champ>
        <Champ label="Date de fin de validité" vide={expiree}>
          <input type="date" className={inputCls} value={dateFin} onChange={(e) => setDateFin(e.target.value)} />
        </Champ>
        {expiree && <p className="-mt-1 text-[12px] text-amber-700">Cette date est passée : vérifiez votre attestation.</p>}
        <BarreEnregistrement
          libelle="Enregistrer l'assurance"
          busy={busy}
          modifie={modifie}
          manquants={manquants}
          onEnregistrer={() => void enregistrer()}
          onAnnuler={complet ? annuler : undefined}
        />
      </div>
  );

  if (integre) return champs;
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
      <EnTeteSection
        numero={2}
        titre="Assurance responsabilité civile (RCP)"
        sousTitre="Recopiez les informations de votre attestation d'assurance."
        etat={modifie ? "modifie" : complet ? "enregistre" : "vide"}
      />
      {champs}
    </div>
  );
}
