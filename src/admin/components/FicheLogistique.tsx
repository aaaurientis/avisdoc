// Fiche logistique d'une journée : formulaire (espace client, Hub) et affichage (Hub, espace client).
/* eslint-disable @typescript-eslint/no-explicit-any */
// Champs : supabase/functions/_shared/fiche-logistique.ts (modèle AvisDoc v1.0).
import { useEffect, useRef, useState } from "react";
import { Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  CONTACT_AVISDOC,
  FICHE_LOGISTIQUE,
  valeurLisible,
  type ChampFiche,
  type Fiche,
} from "../../../supabase/functions/_shared/fiche-logistique";

const visible = (c: ChampFiche, f: Fiche) => !c.si || f[c.si.cle] === c.si.valeur;

const INPUT =
  "mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-[13.5px] text-avisdoc-ink outline-none focus:border-avisdoc-teal disabled:bg-muted/60 disabled:text-muted-foreground";

/** Formulaire. `avisdoc` : les champs réservés à AvisDoc (IDEL) sont modifiables. */
export function FormulaireFiche({
  initiale,
  avisdoc = false,
  occupe = false,
  onEnregistrer,
  onAnnuler,
  chargerGoogle,
}: {
  /** Google Maps chargé (Places) : l'adresse est proposée et normalisée par Google. */
  chargerGoogle?: () => Promise<any>;
  initiale: Fiche;
  avisdoc?: boolean;
  occupe?: boolean;
  onEnregistrer: (f: Fiche) => void;
  onAnnuler: () => void;
}) {
  const [f, setF] = useState<Fiche>(initiale);
  const maj = (cle: string, v: Fiche[string]) => setF((x) => ({ ...x, [cle]: v }));

  // Adresse : autocomplétion Google Places → adresse standardisée (formatted_address).
  const adresseRef = useRef<HTMLInputElement | null>(null);
  const [googleOk, setGoogleOk] = useState(false);
  useEffect(() => {
    if (!chargerGoogle) return;
    let annule = false;
    void (async () => {
      try {
        const google = await chargerGoogle();
        const Places = google?.maps?.places;
        if (annule || !adresseRef.current || !Places?.Autocomplete) return;
        const ac = new Places.Autocomplete(adresseRef.current, {
          componentRestrictions: { country: "fr" },
          fields: ["formatted_address", "name", "types"],
        });
        ac.addListener("place_changed", () => {
          const p = ac.getPlace() ?? {};
          const adresse = String(p.formatted_address ?? "").replace(/, France$/, "");
          // Un établissement (« Usine Michelin ») : son nom devant l'adresse.
          const nom = p.name && !(p.types ?? []).includes("street_address") && !adresse.startsWith(p.name) ? `${p.name}, ` : "";
          if (adresse) maj("adresse", nom + adresse);
        });
        setGoogleOk(true);
      } catch {
        /* sans clé ou script bloqué : saisie libre */
      }
    })();
    return () => {
      annule = true;
    };
  }, [chargerGoogle]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onEnregistrer(f);
      }}
      className="flex flex-col gap-5"
    >
      {FICHE_LOGISTIQUE.map((s) => (
        <fieldset key={s.titre} className="rounded-2xl border border-border p-4">
          <legend className="px-1.5 text-[11.5px] font-bold uppercase tracking-[0.05em] text-muted-foreground">
            {s.titre}
            {s.champs.every((c) => c.avisdoc) && !avisdoc && " · rempli par AvisDoc"}
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {s.champs.filter((c) => visible(c, f)).map((c) => {
              const id = `fl-${c.cle}`;
              const bloque = !!c.fige || (!!c.avisdoc && !avisdoc);
              const large = c.type === "long" || c.type === "adresse" || c.type === "case" || c.type === "ouiNon";
              if (c.type === "case") {
                return (
                  <label key={c.cle} htmlFor={id} className="col-span-full flex items-start gap-2.5 text-[13px] text-avisdoc-ink">
                    <input id={id} type="checkbox" checked={f[c.cle] === true} onChange={(e) => maj(c.cle, e.target.checked)} className="mt-0.5 size-4 accent-[hsl(var(--avisdoc-teal))]" />
                    {c.label}
                  </label>
                );
              }
              if (c.type === "ouiNon") {
                return (
                  <div key={c.cle} className="col-span-full">
                    <p className="text-[13px] text-avisdoc-ink">{c.label}</p>
                    <div role="radiogroup" aria-label={c.label} className="mt-1.5 flex gap-2">
                      {([[true, "Oui"], [false, "Non"]] as const).map(([v, l]) => (
                        <button
                          key={l}
                          type="button"
                          role="radio"
                          aria-checked={f[c.cle] === v}
                          onClick={() => maj(c.cle, f[c.cle] === v ? null : v)}
                          className={cn(
                            "rounded-full border px-4 py-1.5 text-[13px] font-semibold transition-colors",
                            f[c.cle] === v ? "border-avisdoc-ink bg-avisdoc-ink text-white" : "border-border bg-card text-muted-foreground hover:text-avisdoc-ink",
                          )}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              }
              return (
                <label key={c.cle} htmlFor={id} className={cn("block text-[12.5px] text-muted-foreground", large && "col-span-full")}>
                  {c.label}
                  {c.type === "adresse" ? (
                    <>
                      <input
                        id={id}
                        ref={adresseRef}
                        autoComplete="off"
                        value={String(f[c.cle] ?? "")}
                        onChange={(e) => maj(c.cle, e.target.value)}
                        onKeyDown={(e) => {
                          // Entrée valide la suggestion Google sans envoyer le formulaire.
                          if (e.key === "Enter" && googleOk) e.preventDefault();
                        }}
                        placeholder={googleOk ? "Commencez à taper l'adresse ou le nom du site…" : undefined}
                        className={INPUT}
                      />
                      {googleOk && <span className="mt-1 block text-[11.5px] text-muted-foreground">Choisissez une suggestion : l'adresse est normalisée par Google Maps.</span>}
                    </>
                  ) : c.type === "long" ? (
                    <textarea id={id} rows={2} disabled={bloque} value={String(f[c.cle] ?? "")} onChange={(e) => maj(c.cle, e.target.value)} className={INPUT} />
                  ) : (
                    <input
                      id={id}
                      disabled={bloque}
                      type={c.type === "nombre" ? "number" : c.type === "email" ? "email" : c.type === "tel" ? "tel" : "text"}
                      min={c.type === "nombre" ? 0 : undefined}
                      value={f[c.cle] === null || f[c.cle] === undefined ? "" : String(f[c.cle])}
                      onChange={(e) => maj(c.cle, e.target.value)}
                      placeholder={bloque && !c.fige ? "Rempli par AvisDoc" : undefined}
                      className={INPUT}
                    />
                  )}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      <ContactAvisdoc />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onAnnuler} className="rounded-full border border-border px-5 py-2.5 text-[13px] font-semibold text-avisdoc-ink hover:border-avisdoc-ink">
          Annuler
        </button>
        <button type="submit" disabled={occupe} className="rounded-full bg-avisdoc-teal px-5 py-2.5 text-[13px] font-bold text-white transition-[filter] hover:brightness-95 disabled:opacity-50">
          {occupe ? "Enregistrement…" : "Enregistrer la fiche"}
        </button>
      </div>
    </form>
  );
}

export function ContactAvisdoc() {
  return (
    <div className="rounded-2xl bg-muted/60 px-4 py-3 text-[12.5px] text-muted-foreground">
      <span className="font-semibold text-avisdoc-ink">Contact AvisDoc le jour J :</span> {CONTACT_AVISDOC.nom}, {CONTACT_AVISDOC.fonction} ·{" "}
      <a href={`tel:${CONTACT_AVISDOC.telephone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 font-semibold text-avisdoc-teal hover:underline">
        <Phone className="size-3" /> {CONTACT_AVISDOC.telephone}
      </a>
    </div>
  );
}

/** Affichage compact : une case par champ renseigné, section par section. */
export function VueFiche({ fiche, className }: { fiche: Fiche; className?: string }) {
  return (
    <div className={cn("grid grid-cols-1 gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {FICHE_LOGISTIQUE.flatMap((s) => s.champs)
        .filter((c) => visible(c, fiche))
        .map((c) => {
          const v = valeurLisible(c, fiche[c.cle]);
          return (
            <div key={c.cle} className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">{c.label}</div>
              <div className="break-words text-[12.5px] text-avisdoc-ink">{v || "—"}</div>
            </div>
          );
        })}
    </div>
  );
}
