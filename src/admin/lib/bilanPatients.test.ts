import { describe, expect, it } from "vitest";
import { bilanPatients, parRequerant, type AvisPatient } from "../../../supabase/functions/_shared/bilan-patients";

const a = (patient: string, issue: AvisPatient["issue"], requerant = "x@a.fr", sexe: AvisPatient["sexe"] = "F", age: number | null = 50): AvisPatient => ({ patient, issue, sexe, age, requerant });

describe("bilan des patients du rapport", () => {
  it("dédoublonne sur chaque journée et garde la recommandation la plus forte", () => {
    const b = bilanPatients([
      [a("p1", "non"), a("p1", "exerese"), a("p2", "consultation", "x", "H", 80), a("p3", null, "x", "", null)],
      [a("p1", "non")], // revu une autre journée : compte encore
    ]);
    expect(b).toMatchObject({ patients: 4, renseignes: 3, orientes: 2, exerese: 1 });
    expect(b.sexe).toEqual({ femmes: 2, hommes: 1, inconnu: 1 });
    expect(b.ages).toEqual([0, 0, 2, 0, 1, 1]);
  });
  it("numérote les requérants dans tout le rapport, sans leur nom", () => {
    const numeros = new Map<string, number>();
    const j1 = parRequerant([a("p1", "non", "B@a.fr"), a("p2", "non", "c@a.fr"), a("p3", "non", "")], numeros);
    const j2 = parRequerant([a("p4", "non", "c@a.fr"), a("p5", "non", "d@a.fr"), a("p6", "non", "b@a.fr ")], numeros);
    expect(j1.map((r) => r.libelle)).toEqual(["Requérant 1", "Requérant 2", "Requérant non précisé"]);
    expect(j2.map((r) => r.libelle)).toEqual(["Requérant 1", "Requérant 2", "Requérant 3"]);
    expect(JSON.stringify(j2.map((r) => r.libelle))).not.toContain("@");
  });
});
