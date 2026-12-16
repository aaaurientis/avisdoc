// Rapport client — bilan des journées de dépistage d'un contrat (client + devis) ou d'une journée,
// aux couleurs AvisDoc (charte : crème, bleu marine, cyan, accents orange ; Newsreader + Hanken Grotesk).
//
// Page à part, sans le menu du Hub : on l'imprime ou on l'enregistre en PDF depuis le navigateur.
// Seulement au-delà de 10 expertises, et sans aucun chiffre par personne : le client reçoit des
// totaux et des proportions, jamais de quoi reconnaître quelqu'un.

import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import logo from "@/assets/avisdoc-logo.png";
import { besoinsPatients, colonnesSuivi, profilPatients, type ContenuRapport } from "./rapportPdf";
import { Actions, C, capitaliser, Ecran, FondRapport, jourCourt, jourLong, nb, pct, Periode, SANS, Section, SERIF, usePolicesCharte } from "./rapportCommun";
import { useExpertises, useJournees } from "../../data/journeesStore";
import RapportPersonne from "./RapportPersonne";
import { cleJournee, issueDe, rapportPossible, resumer, SEUIL_RAPPORT, type Expertise } from "../../lib/expertises";
import { blocsJournees, memeRegroupement, type JourneeDepistage } from "../../lib/journees";
import { nombrePatients } from "../../lib/patients";
import { bilanPatients, parRequerant, suiviPatients, type AvisPatient } from "../../../../supabase/functions/_shared/bilan-patients";


/** Un compte rendu par requérant ou par expert (?requerant= / ?requis=), sinon le rapport client. */
export default function Rapport() {
  const [params] = useSearchParams();
  return params.has("requerant") || params.has("requis") ? <RapportPersonne /> : <RapportClient />;
}

function RapportClient() {
  usePolicesCharte();
  const [params, setParams] = useSearchParams();
  const { extraction, statut } = useJournees();
  const { index, statut: statutExp, source: sourceExp } = useExpertises();

  const portee = useMemo(() => {
    const toutes = extraction?.journees ?? [];
    const cle = params.get("journee");
    if (cle) {
      const j = toutes.find((x) => cleJournee(x) === cle);
      if (!j) return null;
      // Une journée regroupée (même client, même ville) : le rapport couvre tout le regroupement.
      const membres = memeRegroupement(toutes, j).sort((a, b) => a.date.localeCompare(b.date));
      const debut = membres[0].date;
      const fin = membres[membres.length - 1].date;
      const quand = debut === fin ? `Journée du ${jourLong(debut)}` : `Journée du ${jourLong(debut)} au ${jourLong(fin)}`;
      return { titre: j.client, sousTitre: `${quand} · ${j.lieu}`, journees: membres, uneJournee: true };
    }
    const client = params.get("client") ?? "";
    const devis = params.get("devis") ?? "";
    const tousDevis = params.get("tous_devis") === "1";
    // Période choisie dans la Vue globale : seules les journées entre ces dates (bornes incluses).
    const du = params.get("du");
    const au = params.get("au");
    const journees = toutes
      .filter((j) => j.client === client && (tousDevis || j.devis === devis))
      .filter((j) => (!du || j.date >= du) && (!au || j.date <= au))
      .sort((a, b) => a.date.localeCompare(b.date));
    const nbDevis = new Set(journees.map((j) => j.devis)).size;
    const sousTitre = tousDevis ? `Tous les contrats${nbDevis > 1 ? ` (${nbDevis} devis)` : ""}` : devis ? `Devis ${devis}` : "";
    const periode = du || au ? { du, au } : undefined;
    return journees.length ? { titre: client, sousTitre, journees, uneJournee: false, periode } : null;
  }, [extraction, params]);

  const lignes = useMemo(
    () => (portee?.journees ?? []).map((j) => ({ j, avis: index.get(cleJournee(j)) ?? [] })).filter((l) => l.avis.length > 0),
    [portee, index],
  );
  // Deux créneaux d'un même lieu le même jour partagent leurs avis : chacun n'est compté qu'une fois.
  const avis = useMemo(() => [...new Map(lignes.flatMap((l) => l.avis).map((e) => [e.id, e])).values()], [lignes]);

  // Le navigateur propose le titre de la page comme nom du PDF (impression) : on le rend précis.
  useEffect(() => {
    if (!portee) return;
    const avant = document.title;
    document.title = nomDuRapport(portee);
    return () => {
      document.title = avant;
    };
  }, [portee]);

  const contenu = useMemo(
    () => (portee && rapportPossible(avis.length) ? contenuRapport(portee, lignes, avis, sourceExp?.date ?? "", nomDuRapport(portee)) : null),
    [portee, lignes, avis, sourceExp],
  );
  // Rapport d'un contrat : période réglable (du / au), bornes incluses.
  const changerPeriode = (cle: "du" | "au", v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(cle, v);
    else n.delete(cle);
    setParams(n, { replace: true });
  };
  const periode = portee && !portee.uneJournee ? (
    <Periode du={params.get("du") ?? ""} au={params.get("au") ?? ""} changer={changerPeriode} />
  ) : null;

  if (statut !== "pret" || statutExp !== "pret") {
    return (
      <Ecran>
        <Loader2 className="size-5 animate-spin" /> Préparation du rapport…
      </Ecran>
    );
  }
  if (!portee) return <Ecran>{periode}Aucune journée pour ce contrat sur cette période.</Ecran>;
  if (!rapportPossible(avis.length)) {
    return (
      <Ecran>
        {periode}
        Rapport indisponible : {avis.length} expertise{avis.length > 1 ? "s" : ""} pour cette sélection. Il en faut plus de {SEUIL_RAPPORT}, pour que les chiffres ne puissent désigner personne.
      </Ecran>
    );
  }

  return (
    <FondRapport>
      {contenu && <Actions contenu={contenu} periode={periode} />}
      <Page portee={portee} lignes={lignes} avis={avis} dateExport={sourceExp?.date ?? ""} />
    </FondRapport>
  );
}


/** Un avis vu par le bilan des patients (orientation, sexe, âge, requérant). */
function versAvisPatient(e: Expertise): AvisPatient {
  const i = issueDe(e);
  return {
    patient: e.patientId || `dossier:${e.id}`,
    issue: i === "non-indispensable" ? "non" : i,
    sexe: e.sexe ?? "",
    age: e.anneeNaissance ? Number(e.envoi.slice(0, 4)) - e.anneeNaissance : null,
    requerant: e.requerant,
  };
}

/** Les avis de chaque journée : deux créneaux d'un même lieu le même jour partagent les mêmes avis, comptés une fois. */
const groupesDe = (lignes: Ligne[]) => [...new Set(lignes.map((l) => l.avis))].map((l) => l.map(versAvisPatient));

/** Ce que dit le rapport, pour le PDF dessiné (mêmes calculs que la page affichée ci-dessous). */
function contenuRapport(portee: Portee, lignes: Ligne[], avis: Expertise[], dateExport: string, nomFichier: string): ContenuRapport {
  const r = resumer(avis);
  const bilan = bilanPatients(groupesDe(lignes));
  const debut = lignes[0]?.j.date ?? "";
  const fin = lignes[lignes.length - 1]?.j.date ?? "";
  const tableau = tableauJournees(lignes);
  return {
    nomFichier,
    kicker: `BILAN ${portee.uneJournee ? "DE LA JOURNÉE" : "DES JOURNÉES"} DE DÉPISTAGE`,
    titre: portee.titre,
    sousTitre: [portee.sousTitre, !portee.uneJournee && debut ? (debut === fin ? jourLong(debut) : `du ${jourLong(debut)} au ${jourLong(fin)}`) : ""].filter(Boolean).join(" · "),
    edite: `Édité le ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}`,
    donneesArretees: dateExport ? `Données arrêtées au ${jourLong(dateExport)}` : null,
    chiffres: chiffresCles(portee, lignes, r),
    besoins: besoinsPatients(bilan),
    profil: profilPatients(bilan),
    journees: tableau.length ? tableau.map(({ date, lieu, patients, suivi, suiviP, niveau }) => ({ date, lieu, patients, suivi, suiviP, niveau })) : null,
    note: NOTE,
    moisEdition: capitaliser(new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric" })),
  };
}

const NOTE =
  `Chiffres établis à partir des avis rendus par les dermatologues du réseau AvisDoc lors des journées citées. Patients comptés une fois par journée ; ` +
  `un patient est orienté vers un professionnel de santé quand l'avis conseille une consultation ou une exérèse. Requérants numérotés, sans leur nom. ` +
  `Ce bilan ne contient aucune donnée individuelle ; il n'est établi qu'au-delà de ${SEUIL_RAPPORT} avis, et le suivi d'une ligne n'est montré qu'au-delà de ${SEUIL_RAPPORT} avis, pour qu'aucun chiffre ne permette d'identifier une personne.`;


/** Nom du fichier et titre de l'onglet : « AvisDoc - Bilan des journées - client - devis - date ». */
function nomDuRapport(portee: Portee): string {
  const auj = new Date().toISOString().slice(0, 10);
  const j = portee.journees[0];
  const morceaux = portee.uneJournee
    ? ["AvisDoc", "Bilan de la journée", portee.titre, j?.date, j?.lieu]
    : [
        "AvisDoc",
        "Bilan des journées",
        portee.titre,
        portee.sousTitre.replace(/^Devis /, ""),
        portee.periode ? `${portee.periode.du ?? "debut"} au ${portee.periode.au ?? auj}` : auj,
      ];
  return morceaux
    .filter(Boolean)
    .join(" - ")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type Ligne = { j: JourneeDepistage; avis: Expertise[] };

/** Une ligne du tableau « Les journées » : un requérant (anonymisé), puis ses journées. */
interface LigneTableau {
  cle: string;
  /** « Requérant 1 »… ; pour une journée, sa date. */
  date: string;
  /** Nombre de journées du requérant ; pour une journée, son lieu. */
  lieu: string;
  patients: string;
  /** Patients orientés vers un professionnel de santé ; « — » sur 10 avis ou moins (AIPD). */
  suivi: string;
  suiviP: string;
  /** 1 : journée, affichée sous son requérant. */
  niveau: 0 | 1;
}

/** Les journées avec leurs avis, une fois chacune (deux créneaux d'un même lieu le même jour partagent leurs avis). */
const journeesUniques = (lignes: Ligne[]) => {
  const vus = new Set<Expertise[]>();
  return lignes.filter((l) => !vus.has(l.avis) && vus.add(l.avis)).sort((a, b) => a.j.date.localeCompare(b.j.date));
};

/**
 * Le tableau groupé par requérant : « Requérant 1 », « Requérant 2 »… (jamais le nom), numérotés dans
 * l'ordre de leur première journée, puis leurs journées. Une journée à plusieurs requérants apparaît
 * sous chacun, avec ses seuls avis.
 */
function tableauJournees(lignes: Ligne[]): LigneTableau[] {
  const numeros = new Map<string, number>();
  const parRequerantJ = new Map<string, { libelle: string; journees: { j: JourneeDepistage; avis: AvisPatient[] }[] }>();
  for (const l of journeesUniques(lignes)) {
    for (const r of parRequerant(l.avis.map(versAvisPatient), numeros)) {
      const g = parRequerantJ.get(r.libelle) ?? { libelle: r.libelle, journees: [] };
      g.journees.push({ j: l.j, avis: r.avis });
      parRequerantJ.set(r.libelle, g);
    }
  }
  const rang = (libelle: string) => Number(libelle.replace(/\D/g, "")) || Infinity;
  return [...parRequerantJ.values()]
    .sort((a, b) => rang(a.libelle) - rang(b.libelle))
    .flatMap((g) => {
      const total = bilanPatients(g.journees.map((x) => x.avis));
      const nAvis = g.journees.reduce((s, x) => s + x.avis.length, 0);
      return [
        { cle: g.libelle, date: g.libelle, lieu: `${g.journees.length} journée${g.journees.length > 1 ? "s" : ""}`, ...colonnesSuivi(total, rapportPossible(nAvis)), niveau: 0 as const },
        ...g.journees.map((x) => ({
          cle: `${g.libelle}#${cleJournee(x.j)}`,
          date: jourCourt(x.j.date),
          lieu: x.j.lieu,
          ...colonnesSuivi(suiviPatients(x.avis), rapportPossible(x.avis.length)),
          niveau: 1 as const,
        })),
      ];
    });
}

const unique = (avis: Expertise[]) => [...new Map(avis.map((e) => [e.id, e])).values()];

/** Requérants mobilisés : distincts sur toute la sélection (sans nom vide). */
const nbRequerants = (avis: Expertise[]) => new Set(avis.map((e) => e.requerant.trim().toLowerCase()).filter(Boolean)).size;

/** Journées réalisées, au sens du regroupement (même client, même ville = une journée). */
const nbRealisees = (lignes: Ligne[]) => blocsJournees(lignes.map((l) => l.j)).length;

/**
 * Chiffres clés du rapport : patients vus, avis rendus, journées, avis rendus en 96 h.
 * Patients dédupliqués sur chaque journée (patient_id) ; deux créneaux d'un même lieu le même jour
 * partagent leurs avis et ne sont comptés qu'une fois. Ancien format : un patient par avis.
 */
function chiffresCles(portee: Portee, lignes: Ligne[], r: ReturnType<typeof resumer>): [string, string][] {
  const patients = [...new Set(lignes.map((l) => l.avis))].reduce((s, l) => s + nombrePatients(l), 0);
  const journees = portee.uneJournee ? 1 : nbRealisees(lignes);
  const requerants = nbRequerants(unique(lignes.flatMap((l) => l.avis)));
  return [
    [nb(patients), "patients vus"],
    [nb(r.total), "avis dermatologiques rendus"],
    [nb(journees), journees > 1 ? "journées réalisées" : "journée réalisée"],
    [nb(requerants), requerants > 1 ? "requérants mobilisés" : "requérant mobilisé"],
    [r.delais.mesures > SEUIL_RAPPORT ? `${pct(r.delais.sous96h, r.delais.mesures)} %` : "—", "des avis rendus en moins de 96 h"],
  ];
}

interface Portee {
  titre: string;
  sousTitre: string;
  journees: JourneeDepistage[];
  uneJournee: boolean;
  /** Période choisie dans la Vue globale, si elle a été restreinte. */
  periode?: { du: string | null; au: string | null };
}

function Page({ portee, lignes, avis, dateExport }: { portee: Portee; lignes: Ligne[]; avis: Expertise[]; dateExport: string }) {
  const r = resumer(avis);
  const bilan = bilanPatients(groupesDe(lignes));
  const besoins = besoinsPatients(bilan);
  const profil = profilPatients(bilan);
  const tableau = tableauJournees(lignes);
  const avecTableau = tableau.length > 0;
  const debut = lignes[0]?.j.date ?? "";
  const fin = lignes[lignes.length - 1]?.j.date ?? "";
  const edite = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const moisEdition = new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  let numero = 1;
  const cellule = (sous: boolean) => ({ padding: sous ? "3px 10px" : "5px 10px", textAlign: "right" as const, whiteSpace: "nowrap" as const });

  return (
    <div
      className="rapport-page"
      style={{
        width: "210mm",
        minHeight: "297mm",
        margin: "0 auto",
        background: "#fff",
        color: C.marine,
        fontFamily: SANS,
        boxShadow: "0 10px 40px rgba(20,42,51,.15)",
        padding: "16mm 16mm 12mm",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* En-tête */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <img src={logo} alt="AvisDoc" style={{ height: 44 }} />
        <div style={{ fontSize: 10, color: C.taupe, textAlign: "right" }}>
          Édité le {edite}
          {dateExport && (
            <>
              <br />
              Données arrêtées au {jourLong(dateExport)}
            </>
          )}
        </div>
      </div>

      <div style={{ marginTop: "12mm", fontSize: 10.5, fontWeight: 700, letterSpacing: "0.18em", color: C.orange }}>
        BILAN {portee.uneJournee ? "DE LA JOURNÉE" : "DES JOURNÉES"} DE DÉPISTAGE
      </div>
      <h1 style={{ fontFamily: SERIF, fontWeight: 600, fontSize: 30, lineHeight: 1.15, margin: "6px 0 4px" }}>{portee.titre}</h1>
      <div style={{ fontSize: 12.5, color: C.ardoise }}>
        {[portee.sousTitre, !portee.uneJournee && debut ? (debut === fin ? jourLong(debut) : `du ${jourLong(debut)} au ${jourLong(fin)}`) : ""].filter(Boolean).join(" · ")}
      </div>

      {/* Chiffres clés */}
      <div className="rapport-bloc" style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 10, marginTop: "9mm" }}>
        {chiffresCles(portee, lignes, r).map(([v, l]) => (
          <div key={l} style={{ background: C.creme, border: "1px solid #ECE6DC", borderRadius: 12, padding: "12px 12px 10px" }}>
            <div style={{ fontFamily: SERIF, fontSize: 30, fontWeight: 600, color: C.cyan, lineHeight: 1 }}>{v}</div>
            <div style={{ marginTop: 6, fontSize: 10.5, color: C.ardoise, lineHeight: 1.3 }}>{l}</div>
          </div>
        ))}
      </div>

      {/* Besoins de nouvelles consultations, en patients */}
      {besoins && (
        <div className="rapport-bloc" style={{ marginTop: "6mm", background: "#FDF1EA", border: "1px solid #F6D3BE", borderRadius: 14, padding: "14px 16px", display: "grid", gridTemplateColumns: "1.7fr 1fr", gap: 16 }}>
          <div>
            <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.14em", color: C.orange }}>BESOINS DE NOUVELLES CONSULTATIONS</div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginTop: 6 }}>
              <span style={{ fontFamily: SERIF, fontSize: 38, fontWeight: 600, color: C.orange, lineHeight: 1, whiteSpace: "nowrap" }}>{besoins.orientes.p} %</span>
              <span style={{ fontSize: 12, lineHeight: 1.3 }}>des patients orientés vers un professionnel de santé</span>
            </div>
            <div style={{ marginTop: 6, fontSize: 10.5, color: C.ardoise }}>
              {nb(besoins.orientes.n)} patients sur {nb(besoins.base)}
            </div>
          </div>
          <div style={{ borderLeft: "1px solid #F6D3BE", paddingLeft: 14 }}>
            <div style={{ fontSize: 11, marginTop: 8 }}>dont</div>
            <div style={{ fontFamily: SERIF, fontSize: 26, fontWeight: 600, lineHeight: 1, marginTop: 2 }}>{besoins.exerese.p} %</div>
            <div style={{ marginTop: 4, fontSize: 11 }}>avec une exérèse indispensable ({nb(besoins.exerese.n)} patients)</div>
          </div>
        </div>
      )}

      {/* Profil des patients */}
      {profil && (
        <div className="rapport-bloc">
          <Section numero={`0${numero++}`} titre="Profil des patients" />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 28 }}>
            {(
              [
                ["Sexe", profil.sexe],
                ["Tranche d'âge", profil.ages],
              ] as const
            ).map(([titre, parts]) => (
              <div key={titre}>
                <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.1em", color: C.ardoise, textTransform: "uppercase", marginBottom: 6 }}>{titre}</div>
                {parts.map((x) => (
                  <div key={x.label} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 11.5, marginBottom: 5 }}>
                    <span style={{ width: 100, flex: "none" }}>{x.label}</span>
                    <span style={{ flex: 1, height: 7, borderRadius: 99, background: C.filet, overflow: "hidden" }}>
                      <span style={{ display: "block", width: `${x.p}%`, height: "100%", borderRadius: 99, background: C.cyan }} />
                    </span>
                    <span style={{ width: 38, textAlign: "right", fontWeight: 700 }}>{x.p} %</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div style={{ marginTop: 2, fontSize: 9.5, color: C.ardoise }}>Sur {nb(profil.patients)} patients vus.</div>
        </div>
      )}

      {/* Détail par journée, puis par requérant (anonymisé) */}
      {avecTableau && (
        <>
          <Section numero={`0${numero++}`} titre="Les journées" />
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
            <thead>
              <tr style={{ background: C.marine, color: "#fff" }}>
                <th style={{ textAlign: "left", padding: "6px 10px", fontWeight: 700 }}>Requérant / journée</th>
                <th style={{ textAlign: "left", padding: "6px 10px", fontWeight: 700 }}>Lieu</th>
                <th style={{ textAlign: "right", padding: "6px 10px", fontWeight: 700 }}>Patients vus</th>
                <th style={{ textAlign: "right", padding: "6px 10px", fontWeight: 700 }}>Suivi nécessaire</th>
                <th style={{ textAlign: "right", padding: "6px 10px", fontWeight: 700 }}>%</th>
              </tr>
            </thead>
            <tbody>
              {(() => {
                let rang = 0;
                return tableau.map((l) => {
                  const sous = !!l.niveau;
                  if (!sous) rang++;
                  return (
                    <tr
                      key={l.cle}
                      style={{
                        background: !sous && rang % 2 === 0 ? C.cyanClair : "#fff",
                        borderBottom: `1px solid ${C.filet}`,
                        color: sous ? C.ardoise : C.marine,
                        fontSize: sous ? 10.5 : undefined,
                      }}
                    >
                      <td style={{ padding: sous ? "3px 10px 3px 24px" : "5px 10px" }}>{sous ? `└ ${l.date}` : l.date}</td>
                      <td style={{ padding: sous ? "3px 10px" : "5px 10px" }}>{l.lieu}</td>
                      <td style={cellule(sous)}>{l.patients}</td>
                      <td style={cellule(sous)}>{l.suivi}</td>
                      <td style={{ ...cellule(sous), fontWeight: sous ? 400 : 600 }}>{l.suiviP}</td>
                    </tr>
                  );
                });
              })()}
            </tbody>
          </table>
        </>
      )}

      {/* Méthode + pied de page */}
      <div style={{ marginTop: "auto", paddingTop: "8mm" }}>
        <p style={{ fontSize: 9.5, fontStyle: "italic", color: C.taupe, lineHeight: 1.4, margin: "0 0 8px" }}>{NOTE}</p>
        <div style={{ borderTop: `1px solid ${C.filet}`, paddingTop: 6, display: "flex", justifyContent: "space-between", fontSize: 10, color: C.taupe }}>
          <span>
            <b style={{ color: C.cyan }}>Avis</b>
            <b style={{ color: C.orange }}>Doc</b> · avisdoc.fr · La dermatologie n'attend pas.
          </span>
          <span style={{ textTransform: "capitalize" }}>{moisEdition}</span>
        </div>
      </div>
    </div>
  );
}

