// Compte rendu individuel — l'activité d'un requérant (professionnel qui envoie les dossiers) ou d'un
// expert (requis, dermatologue qui rend les avis) sur une période, aux couleurs AvisDoc.
//
// Même page, même PDF et même choix de période (du / au) que le rapport client. Seulement au-delà de
// 10 avis, et sans aucune donnée individuelle de patient : des totaux et des proportions. La
// personne du compte rendu est nommée ; les autres (requérants d'un expert, experts d'un requérant)
// n'apparaissent pas.

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import logo from "@/assets/avisdoc-logo.png";
import { besoinsPatients, colonnesSuivi, profilPatients, type ContenuRapport } from "./rapportPdf";
import { Actions, C, capitaliser, Ecran, FondRapport, jourCourt, jourLong, nb, pct, Periode, SANS, Section, SERIF, usePolicesCharte } from "./rapportCommun";
import { useExpertises, useJournees } from "../../data/journeesStore";
import { comptesRequerants } from "../../data/comptesRequerants";
import { nomDeEmail, rapportPossible, SEUIL_RAPPORT, type Expertise } from "../../lib/expertises";
import { requisMasque } from "../../lib/masquage";
import type { CompteRequerant } from "../../lib/patients";
import {
  avisDuCompteRendu,
  blocsParClient,
  clePersonne,
  delaiReponse,
  groupesPatients,
  jourDeLAvis,
  journeeDesAvis,
  LIBELLES_PERSONNE,
  patientsParGroupe,
  plusFrequent,
  regrouper,
  versAvisPatient,
  type Regroupement,
  type TypePersonne,
} from "../../lib/comptesRendus";
import { blocsJournees } from "../../lib/journees";
import { bilanPatients, suiviPatients } from "../../../../supabase/functions/_shared/bilan-patients";

const moisLong = (m: string) => (/^\d{4}-\d{2}$/.test(m) ? capitaliser(new Date(`${m}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })) : m);

export default function RapportPersonne() {
  usePolicesCharte();
  const [params, setParams] = useSearchParams();
  const { extraction, statut } = useJournees();
  const { expertises, index, statut: statutExp, source: sourceExp } = useExpertises();
  const [comptes, setComptes] = useState<Map<string, CompteRequerant> | null>(null);

  const type: TypePersonne = params.has("requis") ? "requis" : "requerant";
  const cle = clePersonne(params.get(type));
  const du = params.get("du") || null;
  const au = params.get("au") || null;
  const client = params.get("client") || null;

  useEffect(() => {
    if (type === "requerant") void comptesRequerants().then(setComptes);
  }, [type]);

  const journeeDe = useMemo(() => journeeDesAvis(extraction?.journees ?? [], index), [extraction, index]);
  const avis = useMemo(
    () => avisDuCompteRendu(expertises, { type, cle, plage: { debut: du, fin: au }, client }, journeeDe),
    [expertises, type, cle, du, au, client, journeeDe],
  );
  const regroupement = useMemo(() => regrouper(avis, journeeDe), [avis, journeeDe]);

  // Le nom affiché : compte requerants.avisdoc.fr, sinon le requérant des journées, sinon l'e-mail.
  const nom = useMemo(() => {
    const brut = (type === "requerant" ? avis.find((e) => e.requerant)?.requerant : avis.find((e) => e.requis)?.requis) ?? cle;
    if (type === "requis") return brut;
    const compte = comptes?.get(cle)?.nom;
    if (compte) return compte;
    const desJournees = plusFrequent(regroupement.journees.map((x) => x.j.requerant));
    if (desJournees) return desJournees;
    return brut.includes("@") ? nomDeEmail(brut) : brut;
  }, [type, avis, cle, comptes, regroupement]);

  const masque = type === "requis" && requisMasque(nom);
  const contenu = useMemo(
    () => (rapportPossible(avis.length) && !masque ? contenuCompteRendu({ type, nom, client, du, au, avis, regroupement, dateExport: sourceExp?.date ?? "" }) : null),
    [type, nom, client, du, au, avis, regroupement, sourceExp, masque],
  );

  useEffect(() => {
    if (!contenu) return;
    const avant = document.title;
    document.title = contenu.nomFichier;
    return () => {
      document.title = avant;
    };
  }, [contenu]);

  const changerPeriode = (k: "du" | "au", v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    setParams(n, { replace: true });
  };
  const periode = <Periode du={du ?? ""} au={au ?? ""} changer={changerPeriode} />;
  const libelle = LIBELLES_PERSONNE[type].un;

  if (statut !== "pret" || statutExp !== "pret") {
    return (
      <Ecran>
        <Loader2 className="size-5 animate-spin" /> Préparation du compte rendu…
      </Ecran>
    );
  }
  if (!cle) return <Ecran>Aucun {libelle} choisi.</Ecran>;
  if (masque) return <Ecran>Compte rendu indisponible : les résultats de cet expert sont masqués (Admin › Réglages › Statistiques).</Ecran>;
  if (!avis.length) return <Ecran>{periode}Aucun avis pour ce {libelle} sur cette période.</Ecran>;
  if (!contenu) {
    return (
      <Ecran>
        {periode}
        Compte rendu indisponible : {avis.length} avis pour cette sélection. Il en faut plus de {SEUIL_RAPPORT}, pour que les chiffres ne puissent désigner personne.
      </Ecran>
    );
  }
  return (
    <FondRapport>
      <Actions contenu={contenu} periode={periode} />
      <PageContenu contenu={contenu} />
    </FondRapport>
  );
}

interface Entree {
  type: TypePersonne;
  nom: string;
  client: string | null;
  du: string | null;
  au: string | null;
  avis: Expertise[];
  regroupement: Regroupement;
  dateExport: string;
}

/** Tout ce que dit le compte rendu (page et PDF disent la même chose). */
export function contenuCompteRendu(x: Entree): ContenuRapport {
  const { type, nom, client, avis, regroupement: r } = x;
  const groupes = groupesPatients(r).map((l) => l.map(versAvisPatient));
  const bilan = bilanPatients(groupes);
  const patients = patientsParGroupe(r);
  const journees = blocsJournees(r.journees.map((g) => g.j)).length;
  const horsJournee = r.horsJournee.reduce((s, g) => s + g.avis.length, 0);
  const d = delaiReponse(avis);
  const pctDelai = d.mesures > SEUIL_RAPPORT ? `${pct(d.sous96h, d.mesures)} %` : "—";

  // La période : celle choisie, sinon celle des avis.
  const jours = [...r.journees.map((g) => g.j.date), ...r.horsJournee.flatMap((g) => g.avis.map(jourDeLAvis))].filter(Boolean).sort();
  const debut = x.du ?? jours[0] ?? "";
  const fin = x.au ?? jours[jours.length - 1] ?? "";
  const quand = debut && fin ? (debut === fin ? jourLong(debut) : `du ${jourLong(debut)} au ${jourLong(fin)}`) : "";

  const profession = type === "requerant" ? plusFrequent(avis.map((e) => e.profession)) : "Dermatologue expert";
  const clients = new Set(r.journees.map((g) => g.j.client).filter(Boolean)).size;

  const chiffres: [string, string][] =
    type === "requerant"
      ? [
          [nb(patients), "patients vus"],
          [nb(avis.length), "avis dermatologiques demandés"],
          [nb(journees), journees > 1 ? "journées réalisées" : "journée réalisée"],
          [nb(clients), clients > 1 ? "clients accompagnés" : "client accompagné"],
          [pctDelai, "des avis reçus en moins de 96 h"],
        ]
      : [
          [nb(avis.length), "avis dermatologiques rendus"],
          [nb(patients), "patients examinés"],
          [nb(journees), journees > 1 ? "journées couvertes" : "journée couverte"],
          [d.mesures > SEUIL_RAPPORT && d.medianeH !== null ? `${nb(Math.round(d.medianeH))} h` : "—", "délai médian de réponse"],
          [pctDelai, "des avis rendus en moins de 96 h"],
        ];

  const tableau = blocsParClient(r).flatMap((b) => {
    const tousAvis = b.lignes.flatMap((l) => l.avis);
    const total = bilanPatients(b.lignes.map((l) => l.avis.map(versAvisPatient)));
    const entete = {
      date: b.client ?? "Hors journée",
      lieu: b.client === null ? `${nb(tousAvis.length)} avis` : `${b.nbJournees} journée${b.nbJournees > 1 ? "s" : ""}`,
      ...colonnesSuivi(total, rapportPossible(tousAvis.length)),
      niveau: 0 as const,
    };
    return [
      entete,
      ...b.lignes.map((l) => ({
        date: b.client === null ? moisLong(l.date) : jourCourt(l.date),
        lieu: l.lieu,
        ...colonnesSuivi(suiviPatients(l.avis.map(versAvisPatient)), rapportPossible(l.avis.length)),
        niveau: 1 as const,
      })),
    ];
  });

  const kicker = type === "requerant" ? "COMPTE RENDU D'ACTIVITÉ · REQUÉRANT" : "COMPTE RENDU D'ACTIVITÉ · EXPERT";
  const morceaux = [profession, client ? `Client ${client}` : "", horsJournee && !client ? `dont ${nb(horsJournee)} avis hors journée` : "", quand];
  const auj = new Date().toISOString().slice(0, 10);
  const nomFichier = ["AvisDoc", `Compte rendu ${LIBELLES_PERSONNE[type].un}`, nom, client ?? "", x.du || x.au ? `${x.du ?? "debut"} au ${x.au ?? auj}` : auj]
    .filter(Boolean)
    .join(" - ")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return {
    nomFichier,
    kicker,
    titre: nom,
    sousTitre: morceaux.filter(Boolean).join(" · "),
    edite: `Édité le ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}`,
    donneesArretees: x.dateExport ? `Données arrêtées au ${jourLong(x.dateExport)}` : null,
    chiffres,
    besoins: besoinsPatients(bilan),
    profil: profilPatients(bilan),
    journees: tableau.length ? tableau : null,
    titreTableau: "Activité par client",
    entetes: ["Client / journée", "Lieu", "Patients vus", "Suivi nécessaire", "%"],
    note: noteDe(type),
    moisEdition: capitaliser(new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric" })),
  };
}

function noteDe(type: TypePersonne): string {
  const qui =
    type === "requerant"
      ? "Chiffres établis à partir des dossiers envoyés par ce requérant et des avis rendus par les dermatologues du réseau AvisDoc."
      : "Chiffres établis à partir des avis rendus par cet expert pour le réseau AvisDoc.";
  return (
    `${qui} Un avis compte à la date de sa journée de dépistage, hors journée à sa date d'envoi. Patients comptés une fois par journée (hors journée, une fois par mois) ; ` +
    `un patient est orienté vers un professionnel de santé quand l'avis conseille une consultation ou une exérèse. Délais mesurés depuis fin août 2026. ` +
    `Ce compte rendu ne contient aucune donnée individuelle de patient ; il n'est établi qu'au-delà de ${SEUIL_RAPPORT} avis, et le suivi d'une ligne n'est montré qu'au-delà de ${SEUIL_RAPPORT} avis.`
  );
}

/** La feuille A4 affichée à l'écran : le contenu du compte rendu, comme dans le PDF. */
function PageContenu({ contenu: c }: { contenu: ContenuRapport }) {
  let numero = 1;
  const cellule = (sous: boolean) => ({ padding: sous ? "3px 10px" : "5px 10px", textAlign: "right" as const, whiteSpace: "nowrap" as const });
  const [e1, e2, e3, e4, e5] = c.entetes ?? ["", "", "", "", ""];
  let rang = 0;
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
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <img src={logo} alt="AvisDoc" style={{ height: 44 }} />
        <div style={{ fontSize: 10, color: C.taupe, textAlign: "right" }}>
          {c.edite}
          {c.donneesArretees && (
            <>
              <br />
              {c.donneesArretees}
            </>
          )}
        </div>
      </div>

      <div style={{ marginTop: "12mm", fontSize: 10.5, fontWeight: 700, letterSpacing: "0.18em", color: C.orange }}>{c.kicker}</div>
      <h1 style={{ fontFamily: SERIF, fontWeight: 600, fontSize: 30, lineHeight: 1.15, margin: "6px 0 4px" }}>{c.titre}</h1>
      <div style={{ fontSize: 12.5, color: C.ardoise }}>{c.sousTitre}</div>

      <div className="rapport-bloc" style={{ display: "grid", gridTemplateColumns: `repeat(${c.chiffres.length}, 1fr)`, gap: 10, marginTop: "9mm" }}>
        {c.chiffres.map(([v, l]) => (
          <div key={l} style={{ background: C.creme, border: "1px solid #ECE6DC", borderRadius: 12, padding: "12px 12px 10px" }}>
            <div style={{ fontFamily: SERIF, fontSize: 30, fontWeight: 600, color: C.cyan, lineHeight: 1 }}>{v}</div>
            <div style={{ marginTop: 6, fontSize: 10.5, color: C.ardoise, lineHeight: 1.3 }}>{l}</div>
          </div>
        ))}
      </div>

      {c.besoins && (
        <div className="rapport-bloc" style={{ marginTop: "6mm", background: "#FDF1EA", border: "1px solid #F6D3BE", borderRadius: 14, padding: "14px 16px", display: "grid", gridTemplateColumns: "1.7fr 1fr", gap: 16 }}>
          <div>
            <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.14em", color: C.orange }}>BESOINS DE NOUVELLES CONSULTATIONS</div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginTop: 6 }}>
              <span style={{ fontFamily: SERIF, fontSize: 38, fontWeight: 600, color: C.orange, lineHeight: 1, whiteSpace: "nowrap" }}>{c.besoins.orientes.p} %</span>
              <span style={{ fontSize: 12, lineHeight: 1.3 }}>des patients orientés vers un professionnel de santé</span>
            </div>
            <div style={{ marginTop: 6, fontSize: 10.5, color: C.ardoise }}>
              {nb(c.besoins.orientes.n)} patients sur {nb(c.besoins.base)}
            </div>
          </div>
          <div style={{ borderLeft: "1px solid #F6D3BE", paddingLeft: 14 }}>
            <div style={{ fontSize: 11, marginTop: 8 }}>dont</div>
            <div style={{ fontFamily: SERIF, fontSize: 26, fontWeight: 600, lineHeight: 1, marginTop: 2 }}>{c.besoins.exerese.p} %</div>
            <div style={{ marginTop: 4, fontSize: 11 }}>avec une exérèse indispensable ({nb(c.besoins.exerese.n)} patients)</div>
          </div>
        </div>
      )}

      {c.profil && (
        <div className="rapport-bloc">
          <Section numero={`0${numero++}`} titre="Profil des patients" />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 28 }}>
            {(
              [
                ["Sexe", c.profil.sexe],
                ["Tranche d'âge", c.profil.ages],
              ] as const
            ).map(([titre, parts]) => (
              <div key={titre}>
                <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.1em", color: C.ardoise, textTransform: "uppercase", marginBottom: 6 }}>{titre}</div>
                {parts.map((p) => (
                  <div key={p.label} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 11.5, marginBottom: 5 }}>
                    <span style={{ width: 100, flex: "none" }}>{p.label}</span>
                    <span style={{ flex: 1, height: 7, borderRadius: 99, background: C.filet, overflow: "hidden" }}>
                      <span style={{ display: "block", width: `${p.p}%`, height: "100%", borderRadius: 99, background: C.cyan }} />
                    </span>
                    <span style={{ width: 38, textAlign: "right", fontWeight: 700 }}>{p.p} %</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div style={{ marginTop: 2, fontSize: 9.5, color: C.ardoise }}>Sur {nb(c.profil.patients)} patients vus.</div>
        </div>
      )}

      {c.journees && (
        <>
          <Section numero={`0${numero++}`} titre={c.titreTableau ?? "Les journées"} />
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
            <thead>
              <tr style={{ background: C.marine, color: "#fff" }}>
                <th style={{ textAlign: "left", padding: "6px 10px", fontWeight: 700 }}>{e1}</th>
                <th style={{ textAlign: "left", padding: "6px 10px", fontWeight: 700 }}>{e2}</th>
                <th style={{ textAlign: "right", padding: "6px 10px", fontWeight: 700 }}>{e3}</th>
                <th style={{ textAlign: "right", padding: "6px 10px", fontWeight: 700 }}>{e4}</th>
                <th style={{ textAlign: "right", padding: "6px 10px", fontWeight: 700 }}>{e5}</th>
              </tr>
            </thead>
            <tbody>
              {c.journees.map((l, i) => {
                const sous = l.niveau === 1;
                if (!sous) rang++;
                return (
                  <tr key={i} style={{ background: !sous && rang % 2 === 0 ? C.cyanClair : "#fff", borderBottom: `1px solid ${C.filet}`, color: sous ? C.ardoise : C.marine, fontSize: sous ? 10.5 : undefined }}>
                    <td style={{ padding: sous ? "3px 10px 3px 24px" : "5px 10px", fontWeight: sous ? 400 : 600 }}>{sous ? `└ ${l.date}` : l.date}</td>
                    <td style={{ padding: sous ? "3px 10px" : "5px 10px" }}>{l.lieu}</td>
                    <td style={cellule(sous)}>{l.patients}</td>
                    <td style={cellule(sous)}>{l.suivi}</td>
                    <td style={{ ...cellule(sous), fontWeight: sous ? 400 : 600 }}>{l.suiviP}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}

      <div style={{ marginTop: "auto", paddingTop: "8mm" }}>
        <p style={{ fontSize: 9.5, fontStyle: "italic", color: C.taupe, lineHeight: 1.4, margin: "0 0 8px" }}>{c.note}</p>
        <div style={{ borderTop: `1px solid ${C.filet}`, paddingTop: 6, display: "flex", justifyContent: "space-between", fontSize: 10, color: C.taupe }}>
          <span>
            <b style={{ color: C.cyan }}>Avis</b>
            <b style={{ color: C.orange }}>Doc</b> · avisdoc.fr · La dermatologie n'attend pas.
          </span>
          <span>{c.moisEdition}</span>
        </div>
      </div>
    </div>
  );
}

