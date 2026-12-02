// Onglet « Mes journées » : journées à venir (infos pratiques) et passées (compte rendu et
// facture à déposer). Les journées viennent de l'export, rattachées par l'e-mail du requérant.

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Check, ClipboardList, MapPin, Phone, Receipt } from "lucide-react";
import { toast } from "sonner";
import {
  DEROULEMENT_LABEL,
  type CompteRendu,
  type Deroulement,
} from "../../../supabase/functions/_shared/compte-rendu";
import { portalRepo, type MaJournee, type MesJournees } from "../lib/repo";
import { cn } from "@/lib/utils";
import Uploader from "../components/Uploader";

const jourLong = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

const champ = "w-full rounded-xl border border-border bg-card px-3 py-2.5 text-[14px] outline-none focus:border-avisdoc-teal";

function Choix<T extends string | boolean>({ valeur, options, changer }: { valeur: T | null; options: { v: T; label: string }[]; changer: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={String(o.v)}
          type="button"
          onClick={() => changer(o.v)}
          className={cn("rounded-full border px-3.5 py-1.5 text-[13px] font-semibold", valeur === o.v ? "border-avisdoc-teal bg-avisdoc-teal text-white" : "border-border text-avisdoc-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Formulaire de compte rendu (simple : 5 questions + commentaire). */
function FormulaireCr({ j, onDone }: { j: MaJournee; onDone: () => void }) {
  const [cr, setCr] = useState<Partial<CompteRendu>>(j.cr ?? { realisee: true, commentaire: "" });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<CompteRendu>) => setCr((c) => ({ ...c, ...p }));
  const realisee = cr.realisee !== false;

  const envoyer = async () => {
    setBusy(true);
    try {
      await portalRepo.compteRendu(j.cle, cr);
      toast.success("Compte rendu enregistré. Merci !");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "L'envoi a échoué.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 flex flex-col gap-3 rounded-xl bg-muted/40 p-4">
      <label className="text-[13px] font-semibold text-avisdoc-ink">
        La journée a-t-elle eu lieu ?
        <div className="mt-1.5">
          <Choix valeur={realisee} options={[{ v: true, label: "Oui" }, { v: false, label: "Non, annulée" }]} changer={(v) => set({ realisee: v })} />
        </div>
      </label>
      {realisee && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[13px] font-semibold text-avisdoc-ink">
              Personnes vues
              <input type="number" inputMode="numeric" min={0} className={cn(champ, "mt-1")} value={cr.personnesVues ?? ""} onChange={(e) => set({ personnesVues: e.target.value === "" ? null : Number(e.target.value) })} />
            </label>
            <label className="text-[13px] font-semibold text-avisdoc-ink">
              Dossiers transmis
              <input type="number" inputMode="numeric" min={0} className={cn(champ, "mt-1")} value={cr.dossiersTransmis ?? ""} onChange={(e) => set({ dossiersTransmis: e.target.value === "" ? null : Number(e.target.value) })} />
            </label>
          </div>
          <label className="text-[13px] font-semibold text-avisdoc-ink">
            Déroulement
            <div className="mt-1.5">
              <Choix<Deroulement>
                valeur={cr.deroulement ?? null}
                options={(Object.keys(DEROULEMENT_LABEL) as Deroulement[]).map((v) => ({ v, label: DEROULEMENT_LABEL[v] }))}
                changer={(v) => set({ deroulement: v })}
              />
            </div>
          </label>
          <label className="text-[13px] font-semibold text-avisdoc-ink">
            Le matériel (dermatoscope, connexion) a bien fonctionné ?
            <div className="mt-1.5">
              <Choix valeur={cr.materielOk ?? null} options={[{ v: true, label: "Oui" }, { v: false, label: "Non, un problème" }]} changer={(v) => set({ materielOk: v })} />
            </div>
          </label>
        </>
      )}
      <label className="text-[13px] font-semibold text-avisdoc-ink">
        Commentaire {realisee ? "(obligatoire en cas de difficulté ou de problème)" : "(pourquoi la journée n'a pas eu lieu)"}
        <textarea rows={3} className={cn(champ, "mt-1")} value={cr.commentaire ?? ""} onChange={(e) => set({ commentaire: e.target.value })} />
      </label>
      <button type="button" onClick={() => void envoyer()} disabled={busy} className="rounded-full bg-avisdoc-ink px-5 py-3 text-[14px] font-bold text-white disabled:opacity-40">
        {busy ? "Envoi…" : j.cr ? "Mettre à jour le compte rendu" : "Envoyer le compte rendu"}
      </button>
    </div>
  );
}

function Passee({ j, onChange }: { j: MaJournee; onChange: () => void }) {
  const [crOuvert, setCrOuvert] = useState(false);
  const [busy, setBusy] = useState(false);
  const deposer = async (f: File) => {
    setBusy(true);
    try {
      await portalRepo.deposerFacture(j.cle, f);
      toast.success("Facture déposée.");
      onChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Le dépôt a échoué.");
    } finally {
      setBusy(false);
    }
  };
  const aFaire = !j.crLe || !j.factureDeposeeLe;
  return (
    <div className={cn("rounded-2xl border bg-card p-4 shadow-soft", aFaire ? "border-amber-200" : "border-border")}>
      <div className="text-[14px] font-semibold capitalize text-avisdoc-ink">{jourLong(j.date)}</div>
      <div className="text-[13px] text-muted-foreground">{[j.client, j.lieu].filter(Boolean).join(" · ")}</div>
      <div className="mt-3 flex flex-col gap-2">
        <div className="flex items-center gap-2 text-[13.5px]">
          <ClipboardList className="size-4 text-muted-foreground" />
          <span className="flex-1">Compte rendu</span>
          {j.crLe ? (
            <button type="button" onClick={() => setCrOuvert((o) => !o)} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-emerald-700">
              <Check className="size-3.5" /> Envoyé · modifier
            </button>
          ) : (
            <button type="button" onClick={() => setCrOuvert((o) => !o)} className="rounded-full bg-avisdoc-teal px-3 py-1 text-[12.5px] font-bold text-white">
              Remplir
            </button>
          )}
        </div>
        {crOuvert && <FormulaireCr j={j} onDone={() => { setCrOuvert(false); onChange(); }} />}
        <div className="flex items-center gap-2 text-[13.5px]">
          <Receipt className="size-4 text-muted-foreground" />
          <span className="flex-1">Facture</span>
          {j.factureDeposeeLe && <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-emerald-700"><Check className="size-3.5" /> Déposée</span>}
        </div>
        {!j.factureDeposeeLe ? (
          <Uploader label="Déposer la facture" busy={busy} onFile={(f) => void deposer(f)} />
        ) : null}
      </div>
    </div>
  );
}

function AVenir({ j }: { j: MaJournee }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
      <div className="flex items-center gap-2 text-[14px] font-semibold capitalize text-avisdoc-ink">
        <CalendarDays className="size-4 text-avisdoc-teal" /> {jourLong(j.date)}
      </div>
      <div className="mt-1 text-[13.5px] font-semibold text-avisdoc-ink">{j.client}</div>
      {j.lieu && <div className="mt-1 flex items-start gap-1.5 text-[13px] text-muted-foreground"><MapPin className="mt-0.5 size-3.5 shrink-0" /> {j.lieu}{j.salle ? ` — ${j.salle}` : ""}</div>}
      {j.acces && <div className="mt-1 text-[12.5px] text-muted-foreground">Accès : {j.acces}</div>}
      {(j.contact || j.telephone) && (
        <div className="mt-1 flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <Phone className="size-3.5" /> {j.contact}
          {j.telephone && <a href={`tel:${j.telephone.replace(/\s/g, "")}`} className="font-semibold text-avisdoc-teal">{j.telephone}</a>}
        </div>
      )}
    </div>
  );
}

export default function Journees() {
  const [data, setData] = useState<MesJournees | null>(null);
  const charger = useCallback(async () => {
    try {
      setData(await portalRepo.journees());
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "Impossible de charger vos journées.");
      setData({ rattachement: false, aujourdhui: "", journees: [], erreur: "Chargement impossible." });
    }
  }, []);
  useEffect(() => {
    void charger();
  }, [charger]);

  if (!data) return <div className="py-10 text-center text-sm text-muted-foreground">Chargement…</div>;
  if (!data.rattachement || data.erreur) {
    return (
      <div className="rounded-2xl border border-border bg-card p-5 text-center text-[14px] text-muted-foreground shadow-soft">
        {data.erreur ?? "Vos journées apparaîtront ici très bientôt."}
      </div>
    );
  }

  const aVenir = data.journees.filter((j) => j.date >= data.aujourdhui);
  const passees = data.journees.filter((j) => j.date < data.aujourdhui).reverse();
  // La journée du jour se clôture le soir : son compte rendu est attendu dès aujourd'hui.
  const duJour = aVenir.filter((j) => j.date === data.aujourdhui);
  const aFaire = [...duJour, ...passees].filter((j) => !j.crLe || !j.factureDeposeeLe).length;

  return (
    <div className="flex flex-col gap-6">
      {aFaire > 0 && (
        <div className="rounded-2xl bg-amber-50 p-4 text-[14px] text-amber-800">
          {aFaire} journée{aFaire > 1 ? "s" : ""} attend{aFaire > 1 ? "ent" : ""} un compte rendu ou une facture.
        </div>
      )}
      {duJour.length > 0 && (
        <section>
          <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Aujourd'hui</h2>
          <div className="flex flex-col gap-3">{duJour.map((j) => <Passee key={j.cle} j={j} onChange={() => void charger()} />)}</div>
        </section>
      )}
      <section>
        <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">À venir</h2>
        {aVenir.filter((j) => j.date > data.aujourdhui).length === 0 ? (
          <p className="text-[13.5px] italic text-muted-foreground">Aucune journée programmée.</p>
        ) : (
          <div className="flex flex-col gap-3">{aVenir.filter((j) => j.date > data.aujourdhui).map((j) => <AVenir key={j.cle} j={j} />)}</div>
        )}
      </section>
      <section>
        <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Passées</h2>
        {passees.length === 0 ? (
          <p className="text-[13.5px] italic text-muted-foreground">Aucune journée passée.</p>
        ) : (
          <div className="flex flex-col gap-3">{passees.map((j) => <Passee key={j.cle} j={j} onChange={() => void charger()} />)}</div>
        )}
      </section>
    </div>
  );
}
