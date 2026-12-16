// Admin › E-mails automatiques — la synthèse des e-mails que la plateforme envoie d'elle-même :
// quand, à qui, avec quel objet. Les e-mails planifiés se coupent ici ; les e-mails internes
// à l'équipe changent aussi de destinataires (table admin_mails_reglages, migration 0110).

import { useEffect, useMemo, useState } from "react";
import { Loader2, Mail, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Card, Modal, PageHeader, SectionLabel } from "../components/ui";
import { confirmer } from "../components/Confirmation";
import { useAuth } from "../auth/AuthContext";
import { enregistrerReglageMail, listerReglagesMails } from "../data/mailsReglagesRepo";
import { adresseValide, GROUPES, lireAdresses, MAILS_AUTO, type MailAuto, type ReglageMail } from "../lib/mailsAuto";
import { cn } from "@/lib/utils";

const jour = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

export default function MailsAutomatiques() {
  const { user } = useAuth();
  const [reglages, setReglages] = useState<Map<string, ReglageMail> | null>(null);
  const [tableAbsente, setTableAbsente] = useState(false);
  const [edite, setEdite] = useState<MailAuto | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);

  useEffect(() => {
    void listerReglagesMails().then((r) => {
      setReglages(new Map(r.reglages.map((x) => [x.cle, x])));
      setTableAbsente(r.tableAbsente);
    });
  }, []);

  const enregistrer = async (m: MailAuto, p: Partial<ReglageMail>) => {
    const avant = reglages?.get(m.cle);
    setOccupe(m.cle);
    try {
      const r = await enregistrerReglageMail({
        cle: m.cle,
        actif: p.actif ?? avant?.actif ?? true,
        destinataires: p.destinataires !== undefined ? p.destinataires : avant?.destinataires ?? null,
        modifie_par: user?.email ?? null,
      });
      setReglages((x) => new Map(x).set(m.cle, r));
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setOccupe(null);
    }
  };

  const basculer = async (m: MailAuto) => {
    const actif = reglages?.get(m.cle)?.actif !== false;
    if (actif && !(await confirmer({ titre: `Couper « ${m.titre} » ?`, message: "Plus aucun e-mail de ce type ne partira jusqu'à sa réactivation.", action: "Couper" }))) return;
    if (await enregistrer(m, { actif: !actif })) toast.success(actif ? "E-mail coupé." : "E-mail réactivé.");
  };

  const planifies = MAILS_AUTO.filter((m) => m.declenchement === "planifie").length;
  const coupes = MAILS_AUTO.filter((m) => reglages?.get(m.cle)?.actif === false).length;

  return (
    <div>
      <PageHeader
        title="E-mails automatiques"
        subtitle={`Ce que la plateforme envoie d'elle-même, quand et à qui : ${MAILS_AUTO.length} e-mails, dont ${planifies} planifiés${coupes ? ` · ${coupes} coupé${coupes > 1 ? "s" : ""}` : ""}.`}
      />
      {tableAbsente && (
        <Card className="mb-5 border-amber-300 bg-amber-50 p-4 text-[13px] text-amber-900">
          Les réglages ne sont pas encore enregistrables : jouer la migration <b>0110_mails_reglages.sql</b> dans le SQL Editor de Supabase. La synthèse reste juste.
        </Card>
      )}
      {!reglages ? (
        <Card className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Lecture des réglages…
        </Card>
      ) : (
        GROUPES.map((g) => {
          const liste = MAILS_AUTO.filter((m) => m.groupe === g.cle);
          return (
            <Card key={g.cle} className="mb-6 overflow-hidden">
              <div className="border-b border-border px-5 py-3.5">
                <SectionLabel>{g.titre}</SectionLabel>
                <p className="mt-1 text-[12.5px] text-muted-foreground">{g.aide}</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] table-fixed text-left text-[13px]">
                  <thead>
                    <tr className="text-[11.5px] text-muted-foreground">
                      <th className="w-[26%] px-5 py-2.5 font-semibold">E-mail</th>
                      <th className="w-[28%] px-3 py-2.5 font-semibold">Quand</th>
                      <th className="w-[26%] px-3 py-2.5 font-semibold">À qui</th>
                      <th className="px-5 py-2.5 font-semibold">Réglage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liste.map((m) => (
                      <Ligne key={m.cle} m={m} r={reglages.get(m.cle)} occupe={occupe === m.cle} basculer={() => void basculer(m)} editer={() => setEdite(m)} />
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          );
        })
      )}
      {edite && (
        <Destinataires
          m={edite}
          r={reglages?.get(edite.cle)}
          fermer={() => setEdite(null)}
          enregistrer={async (d) => {
            if (await enregistrer(edite, { destinataires: d })) {
              toast.success("Destinataires enregistrés.");
              setEdite(null);
            }
          }}
        />
      )}
    </div>
  );
}

function Ligne({ m, r, occupe, basculer, editer }: { m: MailAuto; r?: ReglageMail; occupe: boolean; basculer: () => void; editer: () => void }) {
  const actif = r?.actif !== false;
  const perso = m.reglable === "complet" && r?.destinataires?.length ? r.destinataires : null;
  const adresses = perso ?? m.defaut ?? [];
  return (
    <tr className={cn("border-t border-border align-top", !actif && "bg-muted/40")}>
      <td className="px-5 py-3">
        <div className="flex items-center gap-2 font-semibold text-avisdoc-ink">
          <Mail className="size-3.5 shrink-0 text-muted-foreground" />
          {m.titre}
        </div>
        <div className="mt-1 text-[11.5px] text-muted-foreground">Objet : {m.objet}</div>
        <div className="mt-0.5 text-[11px] text-muted-foreground">Fonction : {m.fonction}</div>
      </td>
      <td className="px-3 py-3 text-[12.5px] text-avisdoc-ink">
        <span
          className={cn(
            "mb-1 inline-block rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
            m.declenchement === "planifie" ? "bg-avisdoc-teal/15 text-avisdoc-ink" : "bg-muted text-muted-foreground",
          )}
        >
          {m.declenchement === "planifie" ? "Planifié" : "Sur action"}
        </span>
        <div>{m.quand}</div>
        {m.remarque && <div className="mt-1 text-[11.5px] text-muted-foreground">{m.remarque}</div>}
      </td>
      <td className="px-3 py-3 text-[12.5px] text-avisdoc-ink">
        <div>{m.a}</div>
        {adresses.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {adresses.map((a) => (
              <span key={a} className="rounded-full border border-border bg-card px-2 py-0.5 text-[11.5px]">
                {a}
              </span>
            ))}
          </div>
        )}
        {perso && <div className="mt-1 text-[11px] font-semibold text-avisdoc-ink">Liste modifiée dans l'Admin</div>}
      </td>
      <td className="px-5 py-3 text-[12.5px]">
        {m.reglable ? (
          <div className="flex flex-col items-start gap-2">
            <button
              type="button"
              disabled={occupe}
              onClick={basculer}
              className={cn(
                "inline-flex items-center gap-2 rounded-full border px-3 py-1 font-semibold transition-colors",
                actif ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-border bg-card text-muted-foreground",
              )}
              title={actif ? "Couper cet e-mail" : "Réactiver cet e-mail"}
            >
              {occupe ? <Loader2 className="size-3.5 animate-spin" /> : <span className={cn("size-2 rounded-full", actif ? "bg-emerald-500" : "bg-muted-foreground/50")} />}
              {actif ? "Actif" : "Coupé"}
            </button>
            {m.reglable === "complet" && (
              <button type="button" onClick={editer} className="inline-flex items-center gap-1.5 font-semibold text-avisdoc-ink hover:underline">
                <Pencil className="size-3.5" /> Destinataires
              </button>
            )}
            {r?.updated_at && (
              <div className="text-[11px] text-muted-foreground">
                {r.modifie_par ?? "—"} · {jour(r.updated_at)}
              </div>
            )}
          </div>
        ) : (
          <div className="text-[11.5px] text-muted-foreground">{m.ou ?? "Envoyé à chaque action, non réglable ici."}</div>
        )}
      </td>
    </tr>
  );
}

function Destinataires({ m, r, fermer, enregistrer }: { m: MailAuto; r?: ReglageMail; fermer: () => void; enregistrer: (d: string[] | null) => Promise<void> }) {
  const [texte, setTexte] = useState((r?.destinataires?.length ? r.destinataires : m.defaut ?? []).join("\n"));
  const [occupe, setOccupe] = useState(false);
  const adresses = useMemo(() => lireAdresses(texte), [texte]);
  const fausses = adresses.filter((a) => !adresseValide(a));
  const valider = async (d: string[] | null) => {
    setOccupe(true);
    await enregistrer(d);
    setOccupe(false);
  };
  return (
    <Modal onClose={fermer} width={520}>
      <div className="p-6">
        <h2 className="font-display text-lg font-semibold text-avisdoc-ink">Destinataires — {m.titre}</h2>
        <p className="mt-1 text-[12.5px] text-muted-foreground">Une adresse par ligne (ou séparées par des virgules). Chacune reçoit l'e-mail.</p>
        <textarea
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
          rows={6}
          className="mt-4 w-full rounded-xl border border-border bg-card px-3 py-2 text-[13px] text-avisdoc-ink"
          placeholder="prenom.nom@avisdoc.fr"
        />
        {fausses.length > 0 && <p className="mt-1 text-[12px] font-semibold text-red-700">Adresse{fausses.length > 1 ? "s" : ""} invalide{fausses.length > 1 ? "s" : ""} : {fausses.join(", ")}</p>}
        <p className="mt-2 text-[12px] text-muted-foreground">Par défaut (écrit dans la fonction) : {(m.defaut ?? []).join(", ") || "—"}</p>
        <div className="mt-5 flex flex-wrap justify-between gap-2">
          <button type="button" disabled={occupe || !r?.destinataires} onClick={() => void valider(null)} className="rounded-full border border-border px-4 py-2 text-[13px] font-semibold text-avisdoc-ink disabled:opacity-40">
            Revenir à la liste par défaut
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={fermer} className="rounded-full border border-border px-4 py-2 text-[13px] font-semibold text-muted-foreground">
              Annuler
            </button>
            <button
              type="button"
              disabled={occupe || !adresses.length || fausses.length > 0}
              onClick={() => void valider(adresses)}
              className="rounded-full bg-avisdoc-ink px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-40"
            >
              {occupe ? "Enregistrement…" : "Enregistrer"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
