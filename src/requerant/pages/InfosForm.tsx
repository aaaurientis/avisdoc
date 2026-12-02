// Formulaire « Vos informations » (étape 1) : repris de l'annuaire à l'invitation,
// l'infirmière complète/corrige (civilité, date et lieu de naissance notamment).
// Ces données préremplissent le contrat.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { toast } from "sonner";
import { portalRepo } from "../lib/repo";
import { fetchMapsKey, loadGooglePlaces } from "../lib/googleMaps";
import type { ReqInscription } from "../../admin/req/types";
import { cn } from "@/lib/utils";
import { BarreEnregistrement, Champ, EnTeteSection, ResumeEnregistre, inputCls } from "../components/Formulaire";
import { frDate } from "../lib/dates";

export default function InfosForm({ i, onSaved }: { i: ReqInscription; onSaved: () => void }) {
  const [civilite, setCivilite] = useState(i.civilite ?? "");
  const [prenom, setPrenom] = useState(i.prenom ?? "");
  const [nom, setNom] = useState(i.nom ?? "");
  const [profession, setProfession] = useState(i.profession ?? "");
  const [adresse, setAdresse] = useState(i.adresse ?? "");
  const [codePostal, setCodePostal] = useState(i.codePostal ?? "");
  const [ville, setVille] = useState(i.ville ?? "");
  // Autocomplétion du lieu d'exercice : Google Places si la clé est dispo,
  // sinon repli sur l'API Adresse BAN (gratuite, sans clé).
  const [sugs, setSugs] = useState<{ name: string; postcode: string; city: string; label: string }[]>([]);
  const [googleReady, setGoogleReady] = useState(false);
  const debounce = useRef<number | undefined>(undefined);
  const adresseRef = useRef<HTMLInputElement>(null);

  // Branche Google Places Autocomplete sur le champ adresse si possible.
  useEffect(() => {
    let annule = false;
    void (async () => {
      try {
        const key = await fetchMapsKey();
        if (!key || annule) return;
        const google = await loadGooglePlaces(key);
        if (annule || !adresseRef.current || !google?.maps?.places) return;
        const ac = new google.maps.places.Autocomplete(adresseRef.current, {
          types: ["address"],
          componentRestrictions: { country: "fr" },
          fields: ["address_components"],
        });
        ac.addListener("place_changed", () => {
          const comp: any[] = ac.getPlace()?.address_components ?? [];
          const get = (t: string) => comp.find((c) => c.types?.includes(t))?.long_name ?? "";
          const rue = [get("street_number"), get("route")].filter(Boolean).join(" ");
          setAdresse(rue || get("route"));
          setCodePostal(get("postal_code"));
          setVille(get("locality") || get("municipality"));
          setSugs([]);
        });
        setGoogleReady(true);
      } catch { /* repli BAN */ }
    })();
    return () => { annule = true; };
  }, []);

  const chercherAdresse = (q: string) => {
    if (googleReady) return; // Google gère l'autocomplétion
    window.clearTimeout(debounce.current);
    if (q.trim().length < 3) { setSugs([]); return; }
    debounce.current = window.setTimeout(async () => {
      try {
        const res = await fetch(`https://api-adresse.data.gouv.fr/search/?autocomplete=1&limit=5&q=${encodeURIComponent(q)}`);
        const data = await res.json();
        setSugs((data?.features ?? []).map((f: { properties: Record<string, string> }) => ({
          name: f.properties.name ?? "",
          postcode: f.properties.postcode ?? "",
          city: f.properties.city ?? "",
          label: f.properties.label ?? "",
        })));
      } catch { setSugs([]); }
    }, 250);
  };

  const [rpps, setRpps] = useState(i.rpps ?? "");
  const [dateNaissance, setDateNaissance] = useState(i.dateNaissance ?? "");
  const [lieuNaissance, setLieuNaissance] = useState(i.lieuNaissance ?? "");
  const [busy, setBusy] = useState(false);
  const [ouvert, setOuvert] = useState(!i.infosCompletes);

  const valeurs = {
    civilite, prenom: prenom.trim(), nom: nom.trim(), profession: profession.trim(),
    adresse: adresse.trim(), codePostal: codePostal.trim(), ville: ville.trim(),
    rpps: rpps.trim(), dateNaissance, lieuNaissance: lieuNaissance.trim(),
  };
  const enregistrees = {
    civilite: i.civilite ?? "", prenom: i.prenom ?? "", nom: i.nom ?? "", profession: i.profession ?? "",
    adresse: i.adresse ?? "", codePostal: i.codePostal ?? "", ville: i.ville ?? "",
    rpps: i.rpps ?? "", dateNaissance: i.dateNaissance ?? "", lieuNaissance: i.lieuNaissance ?? "",
  };
  const modifie = (Object.keys(valeurs) as (keyof typeof valeurs)[]).some((k) => valeurs[k] !== enregistrees[k]);

  const manquants = [
    !civilite && "civilité",
    !valeurs.prenom && "prénom",
    !valeurs.nom && "nom",
    !valeurs.profession && "profession",
    !valeurs.rpps && "n° RPPS",
    !valeurs.adresse && "adresse d'exercice",
    !dateNaissance && "date de naissance",
    !valeurs.lieuNaissance && "lieu de naissance",
  ].filter(Boolean) as string[];

  const annuler = () => {
    setCivilite(enregistrees.civilite); setPrenom(enregistrees.prenom); setNom(enregistrees.nom);
    setProfession(enregistrees.profession); setAdresse(enregistrees.adresse); setCodePostal(enregistrees.codePostal);
    setVille(enregistrees.ville); setRpps(enregistrees.rpps); setDateNaissance(enregistrees.dateNaissance);
    setLieuNaissance(enregistrees.lieuNaissance); setSugs([]);
    if (i.infosCompletes) setOuvert(false);
  };

  const enregistrer = async () => {
    setBusy(true);
    try {
      await portalRepo.enregistrerInfos(valeurs);
      toast.success("Vos informations sont enregistrées.");
      setOuvert(false);
      onSaved();
    } catch (e) {
      console.error(e);
      toast.error("L'enregistrement a échoué. Vos saisies sont conservées, réessayez.");
    } finally {
      setBusy(false);
    }
  };

  if (i.infosCompletes && !ouvert) {
    return (
      <ResumeEnregistre
        numero={1}
        titre="Vos informations"
        onModifier={() => setOuvert(true)}
        lignes={[
          [i.civilite, i.prenom, i.nom].filter(Boolean).join(" "),
          [i.profession, i.rpps && `RPPS ${i.rpps}`].filter(Boolean).join(" · "),
          [i.adresse, [i.codePostal, i.ville].filter(Boolean).join(" ")].filter(Boolean).join(", "),
          i.dateNaissance ? `Né(e) le ${frDate(i.dateNaissance)}${i.lieuNaissance ? ` à ${i.lieuNaissance}` : ""}` : "",
        ]}
      />
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
      <EnTeteSection
        numero={1}
        titre="Vos informations"
        sousTitre="Reprises de l'Annuaire Santé : vérifiez et complétez. Elles figureront sur votre convention."
        etat={modifie ? "modifie" : i.infosCompletes ? "enregistre" : "vide"}
      />

      <div className="mt-4 flex flex-col gap-3">
        <Champ label="Civilité">
          <div className="flex gap-2">
            {(["Madame", "Monsieur"] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCivilite(c)}
                className={cn(
                  "flex-1 rounded-full border px-3 py-2 text-[13px] font-semibold transition-colors",
                  civilite === c ? "border-avisdoc-teal bg-avisdoc-teal text-white" : "border-border text-muted-foreground",
                )}
              >
                {c}
              </button>
            ))}
          </div>
        </Champ>
        <div className="flex gap-2.5">
          <Champ label="Prénom" className="flex-1">
            <input className={inputCls} autoComplete="given-name" value={prenom} onChange={(e) => setPrenom(e.target.value)} />
          </Champ>
          <Champ label="Nom" className="flex-1">
            <input className={inputCls} autoComplete="family-name" value={nom} onChange={(e) => setNom(e.target.value)} />
          </Champ>
        </div>
        <Champ label="Profession">
          <input className={inputCls} placeholder="ex. Infirmier(ère)" value={profession} onChange={(e) => setProfession(e.target.value)} />
        </Champ>
        <Champ label="N° RPPS">
          <input className={inputCls} inputMode="numeric" placeholder="11 chiffres" value={rpps} onChange={(e) => setRpps(e.target.value)} />
        </Champ>
        <Champ label="Adresse d'exercice">
          <div className="relative">
            <input
              ref={adresseRef}
              className={inputCls}
              placeholder="Commencez à taper l'adresse…"
              value={adresse}
              onChange={(e) => { setAdresse(e.target.value); chercherAdresse(e.target.value); }}
              autoComplete="off"
            />
            {!googleReady && sugs.length > 0 && (
              <div className="absolute z-10 mt-1 flex w-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-soft">
                {sugs.map((s, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => { setAdresse(s.name); setCodePostal(s.postcode); setVille(s.city); setSugs([]); }}
                    className="flex items-start gap-2 border-b border-border/60 px-3 py-2 text-left text-[13px] transition-colors last:border-b-0 hover:bg-accent"
                  >
                    <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </Champ>
        <div className="flex gap-2.5">
          <Champ label="Code postal" requis={false} className="w-32 shrink-0">
            <input className={inputCls} inputMode="numeric" value={codePostal} onChange={(e) => setCodePostal(e.target.value)} />
          </Champ>
          <Champ label="Ville" requis={false} className="flex-1">
            <input className={inputCls} value={ville} onChange={(e) => setVille(e.target.value)} />
          </Champ>
        </div>
        <div className="flex gap-2.5">
          <Champ label="Date de naissance" className="flex-1">
            <input type="date" className={inputCls} value={dateNaissance} onChange={(e) => setDateNaissance(e.target.value)} />
          </Champ>
          <Champ label="Lieu de naissance" className="flex-1">
            <input className={inputCls} placeholder="Ville" value={lieuNaissance} onChange={(e) => setLieuNaissance(e.target.value)} />
          </Champ>
        </div>

        <BarreEnregistrement
          libelle="Enregistrer mes informations"
          busy={busy}
          modifie={modifie}
          manquants={manquants}
          onEnregistrer={() => void enregistrer()}
          onAnnuler={i.infosCompletes ? annuler : undefined}
        />
      </div>
    </div>
  );
}
