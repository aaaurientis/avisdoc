import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Ban, List, Mail, Map as MapIcon, Trash2, UserPlus, XCircle } from "lucide-react";
import { toast } from "sonner";
import type { ReqInscription } from "../req/types";
import { ETAT_BADGE, ETAT_LABEL, ETATS_A_TRAITER } from "../req/types";
import { reqRepo } from "../req/reqRepo";
import { frDate } from "../lib/format";
import { Badge, Card, PageHeader } from "../components/ui";
import { cn } from "@/lib/utils";
import { confirmer } from "../components/Confirmation";
import InviterModal from "./infirmieres/InviterModal";
import RequerantsCarte from "./infirmieres/RequerantsCarte";
import ActionModal, { type ActionMotif } from "./infirmieres/ActionModal";
import { actionsPossibles } from "../req/types";


type Vue = "toutes" | "a_traiter" | "echeances" | "suspendues";
const VUES: { key: Vue; label: string }[] = [
  { key: "toutes", label: "Toutes" },
  { key: "a_traiter", label: "À traiter" },
  { key: "echeances", label: "Échéances < 30 j" },
  { key: "suspendues", label: "Suspendues" },
];

const BTN = "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-bold transition-[filter] hover:brightness-95 disabled:opacity-40";

function joursAvant(iso: string | null | undefined): number | null {
  if (!iso) return null;
  return Math.round((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

export default function Infirmieres() {
  const [items, setItems] = useState<ReqInscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [vue, setVue] = useState<Vue>("toutes");
  const [affichage, setAffichage] = useState<"liste" | "carte">("liste");
  const [showInvite, setShowInvite] = useState(false);
  const [action, setAction] = useState<{ ins: ReqInscription; action: ActionMotif } | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null); // id de la ligne en cours d'action

  const charger = async () => {
    setLoading(true);
    try {
      setItems(await reqRepo.list());
    } catch (e) {
      console.error(e);
      toast.error("Impossible de charger les inscriptions.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void charger();
  }, []);

  const dansVue = (i: ReqInscription, v: Vue) => {
    if (v === "toutes") return true;
    if (v === "suspendues") return i.etat === "suspendue";
    if (v === "a_traiter") return ETATS_A_TRAITER.includes(i.etat);
    // échéances : pièce validée arrivant à expiration (≤ 30 j), passées incluses
    const j = joursAvant(i.prochaineEcheance);
    return j != null && j <= 30;
  };
  const rows = useMemo(() => items.filter((i) => dansVue(i, vue)), [items, vue]);

  const nomDe = (i: ReqInscription) => `${i.prenom} ${i.nom}`;

  const confirmerAction = async (motif: string) => {
    if (!action) return;
    const { ins, action: a } = action;
    setOccupe(ins.id);
    try {
      await reqRepo.action(ins.id, a, motif);
      toast.success(`${nomDe(ins)} : ${a === "suspendre" ? "suspendue" : a === "refuser" ? "refusée" : "résiliée"}.`);
      setAction(null);
      await charger();
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "L'action a échoué.");
    } finally {
      setOccupe(null);
    }
  };

  const renvoyer = async (i: ReqInscription) => {
    setOccupe(i.id);
    try {
      await reqRepo.renvoyerLien(i.id);
      toast.success(`Lien de connexion renvoyé à ${i.email}.`);
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "L'envoi a échoué.");
    } finally {
      setOccupe(null);
    }
  };

  const supprimer = async (i: ReqInscription) => {
    const ok = await confirmer({
      titre: `Supprimer le profil de ${nomDe(i)} ?`,
      message: "Le dossier, ses pièces, ses contrats, son historique et son accès au portail sont effacés. C'est définitif.",
      action: "Supprimer",
      definitif: true,
    });
    if (!ok) return;
    setOccupe(i.id);
    try {
      await reqRepo.supprimer(i.id);
      toast.success(`Profil de ${nomDe(i)} supprimé.`);
      setItems((xs) => xs.filter((x) => x.id !== i.id));
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "La suppression a échoué.");
    } finally {
      setOccupe(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Requérants"
        subtitle={`${items.length} inscription${items.length > 1 ? "s" : ""}`}
        action={
          <button
            type="button"
            onClick={() => setShowInvite(true)}
            className="hub-btn-accent inline-flex items-center gap-1.5 rounded-full bg-avisdoc-teal px-5 py-2.5 text-sm font-bold text-white"
          >
            <UserPlus className="size-4" /> Inviter
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {VUES.map((v) => {
          const on = vue === v.key;
          return (
            <button
              key={v.key}
              type="button"
              onClick={() => setVue(v.key)}
              className={cn(
                "rounded-full border px-4 py-2 text-[13px] font-semibold transition-colors",
                on
                  ? "border-avisdoc-ink bg-avisdoc-ink text-white"
                  : "border-border bg-card text-muted-foreground hover:text-avisdoc-ink",
              )}
            >
              {v.label}
              <span className={cn("ml-1.5 text-[11.5px]", on ? "text-white/70" : "text-muted-foreground/70")}>
                {items.filter((i) => dansVue(i, v.key)).length}
              </span>
            </button>
          );
        })}
        <div className="ml-auto flex gap-1 rounded-full border border-border bg-card p-1 text-[13px] font-semibold">
          {([["liste", "Liste", List], ["carte", "Carte", MapIcon]] as const).map(([cle, label, Icone]) => (
            <button
              key={cle}
              type="button"
              onClick={() => setAffichage(cle)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition-colors",
                affichage === cle ? "bg-avisdoc-ink text-white" : "text-muted-foreground hover:text-avisdoc-ink",
              )}
            >
              <Icone className="size-3.5" /> {label}
            </button>
          ))}
        </div>
      </div>

      {affichage === "carte" ? (
        <Card className="overflow-hidden">
          <RequerantsCarte items={rows} />
        </Card>
      ) : (
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse">
          <thead>
            <tr className="border-b border-border/60 text-left text-[11px] uppercase tracking-[0.05em] text-muted-foreground">
              <th scope="col" className="px-5 py-3 font-bold">Requérant</th>
              <th scope="col" className="w-[130px] px-2.5 py-3 font-bold">RPPS</th>
              <th scope="col" className="w-[170px] px-2.5 py-3 font-bold">État</th>
              <th scope="col" className="w-[180px] px-2.5 py-3 font-bold">Prochaine échéance</th>
              <th scope="col" className="w-px px-5 py-3 text-right font-bold">Actions</th>
            </tr>
          </thead>
          <tbody>

          {rows.map((i) => {
            const j = joursAvant(i.prochaineEcheance);
            const possible = actionsPossibles(i.etat);
            const busy = occupe === i.id;
            return (
              <tr key={i.id} className="border-b border-border/60 last:border-b-0">
                <td className="max-w-0 px-5 py-3">
                <Link
                  to={`/requerants/${i.id}`}
                  className="block truncate text-[13.5px] font-semibold text-avisdoc-ink hover:text-avisdoc-teal hover:underline"
                >
                  {i.prenom} {i.nom}
                </Link>
                </td>
                <td className="px-2.5 py-3 text-[12.5px] text-muted-foreground">{i.rpps || "—"}</td>
                <td className="px-2.5 py-3">
                  <Badge className={ETAT_BADGE[i.etat]}>{ETAT_LABEL[i.etat]}</Badge>
                </td>
                <td
                  className={cn(
                    "px-2.5 py-3 text-[12.5px]",
                    j != null && j <= 30 ? "font-semibold text-avisdoc-coral" : "text-muted-foreground",
                  )}
                >
                  {i.prochaineEcheance ? frDate(i.prochaineEcheance) : "—"}
                  {j != null && j <= 30 && j >= 0 && ` · J-${j}`}
                  {j != null && j < 0 && " · échue"}
                </td>
                <td className="px-5 py-3">
                <div className="flex flex-nowrap items-center justify-end gap-1 whitespace-nowrap">
                  {possible.renvoyer && (
                    <button type="button" disabled={busy} onClick={() => void renvoyer(i)} title="Renvoyer le lien de connexion par e-mail" className={cn(BTN, "bg-muted text-avisdoc-ink")}>
                      <Mail className="size-3" /> Renvoyer
                    </button>
                  )}
                  {possible.suspendre && (
                    <button type="button" disabled={busy} onClick={() => setAction({ ins: i, action: "suspendre" })} className={cn(BTN, "bg-amber-100 text-amber-700")}>
                      <Ban className="size-3" /> Suspendre
                    </button>
                  )}
                  {possible.refuser && (
                    <button type="button" disabled={busy} onClick={() => setAction({ ins: i, action: "refuser" })} className={cn(BTN, "bg-rose-100 text-rose-700")}>
                      <XCircle className="size-3" /> Refuser
                    </button>
                  )}
                  {possible.resilier && (
                    <button type="button" disabled={busy} onClick={() => setAction({ ins: i, action: "resilier" })} className={cn(BTN, "bg-slate-200 text-slate-700")}>
                      Résilier
                    </button>
                  )}
                  <button type="button" disabled={busy} onClick={() => void supprimer(i)} title="Supprimer le profil" aria-label={`Supprimer le profil de ${nomDe(i)}`} className={cn(BTN, "px-1.5 text-muted-foreground hover:text-avisdoc-coral")}>
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
                </td>
              </tr>
            );
          })}
          </tbody>
        </table>

          {!loading && rows.length === 0 && (
            <div className="px-5 py-10 text-center text-sm text-muted-foreground">
              Aucune inscription dans cette vue.
            </div>
          )}
          {loading && (
            <div className="px-5 py-10 text-center text-sm text-muted-foreground">Chargement…</div>
          )}
      </Card>
      )}

      {action && (
        <ActionModal
          action={action.action}
          nom={nomDe(action.ins)}
          onClose={() => setAction(null)}
          onConfirm={(m) => void confirmerAction(m)}
        />
      )}
      {showInvite && (
        <InviterModal
          onClose={() => setShowInvite(false)}
          onDone={() => { setShowInvite(false); void charger(); }}
        />
      )}
    </div>
  );
}
