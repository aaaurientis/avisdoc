import { describe, expect, it } from "vitest";
import {
  appliquerCorrections,
  lieuComparable,
  numeroDeCle,
  type LigneCorrection,
} from "../../../supabase/functions/_shared/corrections-journees";

const avis = (id: string, p: Partial<{ jour: string; requerant: string; requis: string }> = {}) => ({
  id,
  jour: "2026-05-20",
  requerant: "alice@ex.fr",
  requis: "paul@derm.fr",
  ...p,
});

const tous = [
  avis("a"),
  avis("b", { requerant: "Alice@ex.fr " }),
  avis("c", { requis: "zoe@derm.fr" }),
  avis("d", { requerant: "bob@ex.fr" }),
  avis("e", { jour: "2026-05-21" }),
];

const ligne = (p: Partial<LigneCorrection> = {}): LigneCorrection => ({
  journee_cle: "2026-05-20|mairie de lyon|1",
  date: "2026-05-20",
  client: "Ville de Lyon",
  lieu: "Mairie de Lyon",
  requerants: ["alice@ex.fr"],
  requis: ["paul@derm.fr"],
  updated_at: "2026-12-01",
  ...p,
});

describe("corrections d'affectation côté serveur", () => {
  it("rattache les avis du jour, du requérant et de l'expert choisis", () => {
    const { appliquees, reclamees } = appliquerCorrections(tous, [ligne()]);
    expect(appliquees[0].avis.map((a) => a.id)).toEqual(["a", "b"]);
    expect(appliquees[0].numero).toBe(1);
    expect([...reclamees].sort()).toEqual(["a", "b"]);
  });

  it("sans expert choisi : le requérant et le jour suffisent", () => {
    const { appliquees } = appliquerCorrections(tous, [ligne({ requis: [] })]);
    expect(appliquees[0].avis.map((a) => a.id)).toEqual(["a", "b", "c"]);
  });

  it("une expertise désignée deux fois va à la correction la plus récente", () => {
    const ancienne = ligne({ journee_cle: "2026-05-20|gare|2", lieu: "Gare", updated_at: "2026-11-01" });
    const recente = ligne({ requis: [], updated_at: "2026-12-05" });
    const { appliquees } = appliquerCorrections(tous, [ancienne, recente]);
    expect(appliquees.find((c) => c.lieu === "Mairie de Lyon")!.avis.map((a) => a.id)).toEqual(["a", "b", "c"]);
    expect(appliquees.find((c) => c.lieu === "Gare")!.avis).toEqual([]);
  });

  it("sans requérant, la correction ne rattache rien", () => {
    const { appliquees, reclamees } = appliquerCorrections(tous, [ligne({ requerants: [] })]);
    expect(appliquees).toEqual([]);
    expect(reclamees.size).toBe(0);
  });

  it("numéro et lieu comparables entre le Hub et le serveur", () => {
    expect(numeroDeCle("2026-05-20|mairie de lyon|3")).toBe(3);
    expect(numeroDeCle("2026-05-20|mairie de lyon|")).toBeNull();
    expect(numeroDeCle("h|2026-05-20|lyon 69001|alice")).toBeNull();
    expect(lieuComparable("Mairie  de Lyon – Hall")).toBe(lieuComparable("mairie de lyon hall"));
  });
});
