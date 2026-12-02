import { describe, expect, it } from "vitest";
import { finUrssaf, problemeDateUrssaf } from "../../../supabase/functions/_shared/urssaf";

describe("attestation URSSAF", () => {
  const ref = new Date("2026-12-02T10:00:00Z");
  it("vaut 6 mois", () => {
    expect(finUrssaf("2026-11-15")).toBe("2027-05-15");
  });
  it("accepte une attestation récente", () => {
    expect(problemeDateUrssaf("2026-11-15", ref)).toBeNull();
  });
  it("refuse une date future, absente ou trop ancienne", () => {
    expect(problemeDateUrssaf("2026-12-10", ref)).toMatch(/futur/);
    expect(problemeDateUrssaf("", ref)).toMatch(/Indiquez/);
    expect(problemeDateUrssaf("2026-05-01", ref)).toMatch(/plus de 6 mois/);
  });
});
