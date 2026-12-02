// Tableau de bord — les journées de dépistage d'aujourd'hui et de la semaine (lundi → dimanche).
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { LIEN_ACTION, Section, Vide } from "../../components/gabarit";
import { useJournees } from "../../data/journeesStore";
import { aujourdhuiISO, journeesEntre, lundiDe, plusJours, type JourneeDepistage } from "../../lib/journees";
import { PastilleEtat, capitale, jour } from "./commun";

export default function EncartJournees() {
  const { statut, source, extraction } = useJournees();
  const auj = aujourdhuiISO();
  const lundi = lundiDe(auj);
  const dimanche = plusJours(lundi, 6);
  const toutes = extraction?.journees ?? [];
  const duJour = journeesEntre(toutes, auj, auj);
  const semaine = journeesEntre(toutes, lundi, dimanche);

  return (
    <Section titre="Journées de dépistage" action={<Link to="/journees/calendrier" className={LIEN_ACTION}>Voir les journées</Link>}>

      {!source ? (
        statut !== "pret" ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Lecture de l'extraction…
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            L'extraction des journées n'a pas pu être lue depuis S3.{" "}
            <Link to="/journees" className="font-semibold text-avisdoc-teal hover:underline">
              Voir le détail
            </Link>
          </p>
        )
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Colonne titre={`Aujourd'hui · ${capitale(jour(auj, { weekday: "long", day: "numeric", month: "long" }))}`} liste={duJour} vide="Aucune journée aujourd'hui." />
          <Colonne
            titre={`Cette semaine · du ${jour(lundi, { day: "numeric", month: "short" })} au ${jour(dimanche, { day: "numeric", month: "short" })}`}
            liste={semaine}
            vide="Aucune journée cette semaine."
            avecDate
          />
        </div>
      )}
    </Section>
  );
}

function Colonne({ titre, liste, vide, avecDate = false }: { titre: string; liste: JourneeDepistage[]; vide: string; avecDate?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <div className="text-[12px] font-bold uppercase tracking-[0.05em] text-muted-foreground">{titre}</div>
        <div className="shrink-0 text-[20px] font-bold text-avisdoc-ink">{liste.length}</div>
      </div>
      {liste.length === 0 ? (
        <Vide>{vide}</Vide>
      ) : (
        <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-xl border border-border">
          {liste.map((j) => (
            <div key={j.id} className="flex items-center gap-3 px-4 py-3 text-[13px]">
              {avecDate && <span className="w-16 shrink-0 font-semibold text-avisdoc-ink">{capitale(jour(j.date, { weekday: "short", day: "numeric" }))}</span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-avisdoc-ink">
                  {j.client}
                  {j.numero !== null && <span className="ml-1 font-normal text-muted-foreground">· {j.numero}{j.commandees ? `/${j.commandees}` : ""}</span>}
                </span>
                <span className="block truncate text-[12px] text-muted-foreground">
                  {j.lieu || "lieu non renseigné"} · {j.requis || "requis non renseigné"}
                </span>
              </span>
              <PastilleEtat j={j} court />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
