// Champ adresse avec suggestions : Google Places (API « New ») si la clé le permet,
// sinon la Base Adresse Nationale (api-adresse.data.gouv.fr, sans clé). La liste est la nôtre
// (pas le menu de Google) : elle s'affiche aussi dans une fenêtre modale.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";

interface Suggestion {
  libelle: string;
  detail?: string;
  /** Adresse définitive (BAN) ; pour Google, résolue au choix (fetchFields). */
  adresse?: string;
  prediction?: any;
}

type Source = "google" | "ban";

/** « 1 Rue X, 03410 Domérat, France » → sans « , France ». */
const sansPays = (s: string) => s.replace(/,\s*France$/i, "").trim();

async function suggestionsGoogle(places: any, q: string, jeton: any): Promise<Suggestion[]> {
  const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
    input: q,
    includedRegionCodes: ["fr"],
    language: "fr",
    region: "fr",
    sessionToken: jeton,
  });
  return (suggestions ?? [])
    .map((s: any) => s.placePrediction)
    .filter(Boolean)
    .slice(0, 6)
    .map((p: any) => ({
      libelle: p.mainText?.text ?? p.text?.text ?? "",
      detail: p.secondaryText?.text ?? "",
      prediction: p,
    }));
}

async function suggestionsBan(q: string): Promise<Suggestion[]> {
  const res = await fetch(`https://api-adresse.data.gouv.fr/search/?autocomplete=1&limit=6&q=${encodeURIComponent(q)}`);
  if (!res.ok) return [];
  const data = await res.json();
  return (data?.features ?? []).map((f: any) => ({
    libelle: f.properties?.name ?? f.properties?.label ?? "",
    detail: [f.properties?.postcode, f.properties?.city].filter(Boolean).join(" "),
    adresse: f.properties?.label ?? "",
  }));
}

/** Adresse retenue pour une suggestion Google : nom du site devant, pour un établissement. */
async function adresseGoogle(s: Suggestion): Promise<string> {
  const place = s.prediction.toPlace();
  await place.fetchFields({ fields: ["formattedAddress", "displayName", "types"] });
  const adresse = sansPays(place.formattedAddress ?? "");
  const nom = place.displayName ?? "";
  const etablissement = !(place.types ?? []).some((t: string) => ["street_address", "premise", "route", "subpremise"].includes(t));
  return etablissement && nom && !adresse.startsWith(nom) ? `${nom}, ${adresse}` : adresse;
}

export default function ChampAdresse({
  id,
  valeur,
  onChange,
  chargerGoogle,
  className,
}: {
  id: string;
  valeur: string;
  onChange: (v: string) => void;
  chargerGoogle?: () => Promise<any>;
  className?: string;
}) {
  const [sugs, setSugs] = useState<Suggestion[]>([]);
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(-1);
  const [charge, setCharge] = useState(false);
  const [source, setSource] = useState<Source>("ban");
  const places = useRef<any>(null);
  const jeton = useRef<any>(null);
  const minuterie = useRef<number>();
  const derniere = useRef("");

  // Google Places (New) si disponible ; sinon on reste sur la BAN.
  useEffect(() => {
    if (!chargerGoogle) return;
    let annule = false;
    void (async () => {
      try {
        const google = await chargerGoogle();
        const lib = await google?.maps?.importLibrary?.("places");
        if (annule || !lib?.AutocompleteSuggestion) return;
        places.current = lib;
        jeton.current = new lib.AutocompleteSessionToken();
        setSource("google");
      } catch (e) {
        console.warn("Google Places indisponible, repli sur la Base Adresse Nationale :", e);
      }
    })();
    return () => {
      annule = true;
    };
  }, [chargerGoogle]);

  const chercher = (q: string) => {
    window.clearTimeout(minuterie.current);
    derniere.current = q;
    if (q.trim().length < 3) {
      setSugs([]);
      return;
    }
    minuterie.current = window.setTimeout(async () => {
      setCharge(true);
      let r: Suggestion[] = [];
      if (places.current) {
        try {
          r = await suggestionsGoogle(places.current, q, jeton.current);
        } catch (e) {
          // Clé sans « Places API (New) », quota… : la BAN prend le relais.
          console.warn("Google Places en erreur, repli sur la Base Adresse Nationale :", e);
          places.current = null;
          setSource("ban");
        }
      }
      if (!places.current) r = await suggestionsBan(q).catch(() => []);
      if (derniere.current === q) {
        setSugs(r);
        setActif(-1);
        setOuvert(true);
      }
      setCharge(false);
    }, 250);
  };

  const choisir = async (s: Suggestion) => {
    setOuvert(false);
    setSugs([]);
    if (s.adresse !== undefined) {
      onChange(s.adresse);
      return;
    }
    try {
      onChange(await adresseGoogle(s));
    } catch {
      onChange([s.libelle, s.detail].filter(Boolean).join(", "));
    }
    // Une session Google = des frappes + un choix.
    if (places.current) jeton.current = new places.current.AutocompleteSessionToken();
  };

  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-expanded={ouvert && sugs.length > 0}
        aria-controls={`${id}-liste`}
        aria-autocomplete="list"
        autoComplete="off"
        value={valeur}
        placeholder="Commencez à taper l'adresse ou le nom du site…"
        onChange={(e) => {
          onChange(e.target.value);
          chercher(e.target.value);
        }}
        onFocus={() => sugs.length && setOuvert(true)}
        onBlur={() => window.setTimeout(() => setOuvert(false), 150)}
        onKeyDown={(e) => {
          if (!ouvert || !sugs.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActif((a) => Math.min(a + 1, sugs.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActif((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            void choisir(sugs[Math.max(actif, 0)]);
          } else if (e.key === "Escape") setOuvert(false);
        }}
        className={className}
      />
      {charge && <Loader2 className="absolute right-3 top-[calc(50%+2px)] size-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
      {ouvert && sugs.length > 0 && (
        <ul id={`${id}-liste`} role="listbox" className="absolute left-0 right-0 z-10 mt-1 max-h-72 overflow-auto rounded-xl border border-border bg-card py-1 shadow-floating">
          {sugs.map((s, i) => (
            <li
              key={`${s.libelle}-${i}`}
              role="option"
              aria-selected={i === actif}
              onMouseDown={(e) => {
                e.preventDefault();
                void choisir(s);
              }}
              className={cn("flex cursor-pointer items-start gap-2 px-3 py-2 text-[13px]", i === actif ? "bg-accent" : "hover:bg-accent")}
            >
              <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block truncate font-semibold text-avisdoc-ink">{s.libelle}</span>
                {s.detail && <span className="block truncate text-[12px] text-muted-foreground">{s.detail}</span>}
              </span>
            </li>
          ))}
          <li className="px-3 pt-1 text-right text-[10.5px] text-muted-foreground">
            {source === "google" ? "Suggestions Google Maps" : "Base Adresse Nationale"}
          </li>
        </ul>
      )}
    </div>
  );
}
