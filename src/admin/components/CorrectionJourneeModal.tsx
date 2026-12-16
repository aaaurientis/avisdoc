// Corriger l'affectation d'une journée : choisir ses requérants et ses experts. Les expertises
// envoyées ce jour-là par ces requérants, et rendues par ces experts, sont rattachées à la journée
// (elles quittent la journée où l'extraction les mettait). Ouverte depuis Admin › Affectations des
// journées et depuis le détail d'une journée.

import { useEffect, useMemo, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "./ui";
import { confirmer } from "./Confirmation";
import { useAuth } from "../auth/AuthContext";
import { annulerCorrection, corrigerJournee, useCorrections, useExpertises } from "../data/journeesStore";
import { comptesRequerants } from "../data/comptesRequerants";
import { cleJournee, nomDeEmail, type Expertise } from "../lib/expertises";
import { cleP, cleRequis, expertisesDeLaCorrection } from "../lib/correctionsJournees";
import { departementDe } from "../lib/typologies";
import type { JourneeDepistage } from "../lib/journees";
import type { CompteRequerant } from "../lib/patients";
import { cn } from "@/lib/utils";

const jourLong = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

interface Choix {
  cle: string;
  nom: string;
  /** Expertises de la personne envoyées ce jour-là. */
  n: number;
  /** Dont pour des patients du département de la journée. */
  dansDep: number;
}

/** Les personnes des expertises envoyées ce jour-là, les plus actives d'abord. */
function choixDe(liste: Expertise[], champ: (e: Expertise) => string, dep: string | null, cleDe: (e: Expertise) => string = champ): Choix[] {
  const m = new Map<string, Choix>();
  for (const e of liste) {
    const nom = champ(e).trim();
    const cle = cleP(cleDe(e));
    if (!cle) continue;
    const c = m.get(cle) ?? { cle, nom, n: 0, dansDep: 0 };
    c.n++;
    if (dep && (e.departementPatient ?? "").replace(/^2[AB]$/i, "20") === dep) c.dansDep++;
    m.set(cle, c);
  }
  return [...m.values()].sort((a, b) => b.dansDep - a.dansDep || b.n - a.n || a.nom.localeCompare(b.nom));
}

export default function CorrectionJourneeModal({
  j,
  onClose,
  initiale,
}: {
  j: JourneeDepistage;
  onClose: () => void;
  /** Choix proposés d'avance (proposition de correction). */
  initiale?: { requerants: string[]; requis: string[] };
}) {
  const { user } = useAuth();
  const { expertises, index, statut } = useExpertises();
  const corrections = useCorrections();
  const cle = cleJournee(j);
  const existante = corrections.find((c) => c.journee_cle === cle);
  const [comptes, setComptes] = useState<Map<string, CompteRequerant>>(new Map());
  useEffect(() => {
    void comptesRequerants().then(setComptes);
  }, []);

  const dep = departementDe(j.lieu);
  const duJour = useMemo(() => expertises.filter((e) => e.envoi.slice(0, 10) === j.date), [expertises, j.date]);
  const actuelles = index.get(cle) ?? [];

  // Choix de départ : la correction enregistrée, sinon la proposition, sinon les personnes des expertises actuelles.
  const [requerants, setRequerants] = useState<Set<string>>(
    () => new Set(existante?.requerants ?? initiale?.requerants ?? [...new Set(actuelles.map((e) => cleP(e.requerant)).filter(Boolean))]),
  );
  // Correction enregistrée avec des noms d'experts (avant les e-mails) : ramenée aux clés actuelles.
  const [requis, setRequis] = useState<Set<string>>(
    () =>
      new Set(
        (existante?.requis ?? initiale?.requis ?? actuelles.map(cleRequis))
          .map((r) => {
            const e = duJour.find((x) => cleP(x.requis) === cleP(r));
            return e ? cleRequis(e) : cleP(r);
          })
          .filter(Boolean),
      ),
  );
  const [note, setNote] = useState(existante?.note ?? "");
  const [occupe, setOccupe] = useState(false);

  const listeRequerants = useMemo(() => choixDe(duJour, (e) => e.requerant, dep), [duJour, dep]);
  // Experts : ceux des requérants choisis ce jour-là (tous si aucun requérant n'est choisi).
  const listeRequis = useMemo(
    () => choixDe(requerants.size ? duJour.filter((e) => requerants.has(cleP(e.requerant))) : duJour, (e) => e.requis, dep, cleRequis),
    [duJour, requerants, dep],
  );
  const apercu = useMemo(() => expertisesDeLaCorrection({ date: j.date, requerants: [...requerants], requis: [...requis] }, expertises), [j.date, requerants, requis, expertises]);
  const ailleurs = useMemo(() => {
    const ici = new Set(actuelles.map((e) => e.id));
    const autres = new Set([...index.entries()].filter(([k]) => k !== cle).flatMap(([, l]) => l.map((e) => e.id)));
    return { deplacees: apercu.filter((e) => !ici.has(e.id) && autres.has(e.id)).length, retirees: actuelles.filter((e) => !apercu.some((a) => a.id === e.id)).length };
  }, [apercu, actuelles, index, cle]);

  const nomRequerant = (c: Choix) => comptes.get(c.cle)?.nom || (c.nom.includes("@") ? nomDeEmail(c.nom) : c.nom);
  const basculer = (s: Set<string>, set: (s: Set<string>) => void, k: string) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    set(n);
  };

  const enregistrer = async () => {
    if (!requerants.size) return toast.error("Choisissez au moins un requérant.");
    setOccupe(true);
    try {
      await corrigerJournee({
        journee_cle: cle,
        date: j.date,
        client: j.client,
        lieu: j.lieu,
        // Un expert décoché parce que ses requérants ne sont plus choisis ne doit pas rester.
        requerants: [...requerants],
        requis: [...requis].filter((r) => listeRequis.some((c) => c.cle === r)),
        note: note.trim() || null,
        modifie_par: user?.email ?? null,
      });
      toast.success(`Journée corrigée : ${apercu.length} expertise${apercu.length > 1 ? "s" : ""} rattachée${apercu.length > 1 ? "s" : ""}.`);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setOccupe(false);
    }
  };

  const retirer = async () => {
    if (!(await confirmer({ titre: "Retirer la correction ?", message: "La journée reprendra les expertises de l'extraction. Vous pourrez la corriger à nouveau.", action: "Retirer" }))) return;
    setOccupe(true);
    try {
      await annulerCorrection(cle);
      toast.success("Correction retirée.");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setOccupe(false);
    }
  };

  return (
    <Modal onClose={onClose} width={720}>
      <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-avisdoc-coral">Corriger l'affectation</div>
      <h2 className="mt-1 font-display text-xl font-semibold text-avisdoc-ink">{j.client || "(sans client)"}</h2>
      <p className="text-[13px] text-muted-foreground">
        {jourLong(j.date)} · {j.lieu}
        {dep ? ` · département ${dep}` : ""}
      </p>
      <p className="mt-3 text-[12.5px] text-muted-foreground">
        Les expertises envoyées ce jour-là par les requérants cochés, et rendues par les experts cochés (aucun expert coché : tous), seront rattachées à cette journée, même si l'extraction les met ailleurs.
      </p>

      {statut !== "pret" ? (
        <p className="mt-4 flex items-center gap-2 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Lecture des expertises…
        </p>
      ) : !duJour.length ? (
        <p className="mt-4 text-[13px] text-muted-foreground">Aucune expertise envoyée ce jour-là dans l'extraction.</p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Liste
            titre="Requérants ce jour-là"
            choix={listeRequerants}
            coches={requerants}
            basculer={(k) => basculer(requerants, setRequerants, k)}
            nom={nomRequerant}
            sousNom={(c) => (nomRequerant(c) !== c.nom ? c.nom : "")}
            dep={dep}
          />
          <Liste titre="Experts de ces expertises" choix={listeRequis} coches={requis} basculer={(k) => basculer(requis, setRequis, k)} nom={(c) => c.nom} dep={dep} />
        </div>
      )}

      <label className="mt-4 block text-[12px] font-semibold text-muted-foreground">
        Note (facultative)
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Pourquoi cette correction" className="mt-1 w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-[13px] font-normal text-avisdoc-ink" />
      </label>

      <div className="mt-4 rounded-xl bg-muted/50 px-4 py-3 text-[13px] text-avisdoc-ink">
        <b>{apercu.length}</b> expertise{apercu.length > 1 ? "s" : ""} rattachée{apercu.length > 1 ? "s" : ""} à la journée (aujourd'hui : {actuelles.length})
        {ailleurs.deplacees > 0 && (
          <span className="font-semibold text-amber-700">
            {" "}· {ailleurs.deplacees} retirée{ailleurs.deplacees > 1 ? "s" : ""} d'une autre journée (vérifiez qu'il n'y avait pas deux journées ce jour-là)
          </span>
        )}
        {ailleurs.retirees > 0 && <> · {ailleurs.retirees} ne seront plus rattachées à celle-ci</>}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        {existante && (
          <button type="button" onClick={() => void retirer()} disabled={occupe} className="mr-auto inline-flex items-center gap-1.5 rounded-full border border-border px-3.5 py-1.5 text-[13px] font-semibold text-red-700 hover:border-red-700">
            <Trash2 className="size-3.5" /> Retirer la correction
          </button>
        )}
        <button type="button" onClick={onClose} className="rounded-full border border-border px-4 py-1.5 text-[13px] font-semibold text-avisdoc-ink">
          Fermer
        </button>
        <button
          type="button"
          onClick={() => void enregistrer()}
          disabled={occupe || !requerants.size || statut !== "pret"}
          className="inline-flex items-center gap-1.5 rounded-full bg-avisdoc-ink px-4 py-1.5 text-[13px] font-semibold text-white disabled:opacity-50"
        >
          {occupe && <Loader2 className="size-3.5 animate-spin" />} Enregistrer la correction
        </button>
      </div>
      {existante?.modifie_par && (
        <p className="mt-3 text-right text-[11.5px] text-muted-foreground">
          Corrigée par {existante.modifie_par}
          {existante.updated_at ? ` le ${new Date(existante.updated_at).toLocaleDateString("fr-FR")}` : ""}
        </p>
      )}
    </Modal>
  );
}

function Liste({
  titre,
  choix,
  coches,
  basculer,
  nom,
  sousNom,
  dep,
}: {
  titre: string;
  choix: Choix[];
  coches: Set<string>;
  basculer: (cle: string) => void;
  nom: (c: Choix) => string;
  sousNom?: (c: Choix) => string;
  dep: string | null;
}) {
  return (
    <div>
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">{titre}</div>
      <div className="max-h-64 overflow-y-auto rounded-xl border border-border">
        {!choix.length && <p className="px-3 py-2 text-[12.5px] text-muted-foreground">Aucun.</p>}
        {choix.map((c) => (
          <label key={c.cle} className={cn("flex cursor-pointer items-start gap-2.5 border-b border-border px-3 py-2 text-[13px] last:border-b-0", coches.has(c.cle) && "bg-avisdoc-teal/10")}>
            <input type="checkbox" checked={coches.has(c.cle)} onChange={() => basculer(c.cle)} className="mt-0.5" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-avisdoc-ink">{nom(c)}</span>
              {sousNom?.(c) && <span className="block truncate text-[11.5px] text-muted-foreground">{sousNom(c)}</span>}
            </span>
            <span className="shrink-0 text-right text-[12px] text-muted-foreground" title={dep ? `dont ${c.dansDep} pour des patients du département ${dep}` : undefined}>
              {c.n}
              {dep && c.dansDep > 0 && <span className="ml-1 text-avisdoc-teal">· {c.dansDep} dép.</span>}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
