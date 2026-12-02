import { describe, expect, it } from "vitest";
import { validerCompteRendu } from "../../../supabase/functions/_shared/compte-rendu";
import { corriger, QUIZ } from "../../../supabase/functions/_shared/quiz";

describe("compte rendu de journée", () => {
  const base = { realisee: true, personnesVues: 42, dossiersTransmis: 5, deroulement: "bien", materielOk: true, commentaire: "" };

  it("accepte une journée bien passée sans commentaire", () => {
    expect(validerCompteRendu(base).cr).toMatchObject({ personnesVues: 42, deroulement: "bien" });
  });
  it("exige un commentaire en cas de difficulté ou de matériel en défaut", () => {
    expect(validerCompteRendu({ ...base, deroulement: "difficile" }).erreur).toMatch(/commentaire/);
    expect(validerCompteRendu({ ...base, materielOk: false }).erreur).toMatch(/commentaire/);
    expect(validerCompteRendu({ ...base, materielOk: false, commentaire: "Dermatoscope HS" }).cr).toBeTruthy();
  });
  it("exige les nombres et refuse les valeurs négatives", () => {
    expect(validerCompteRendu({ ...base, personnesVues: "" }).erreur).toMatch(/personnes/);
    expect(validerCompteRendu({ ...base, dossiersTransmis: -1 }).erreur).toMatch(/dossiers/);
  });
  it("une journée annulée ne demande que le motif", () => {
    expect(validerCompteRendu({ realisee: false, commentaire: "" }).erreur).toBeTruthy();
    expect(validerCompteRendu({ realisee: false, commentaire: "Salle indisponible" }).cr).toMatchObject({ realisee: false, personnesVues: null });
  });
});

describe("quiz", () => {
  it("applique le seuil de réussite", () => {
    const sauvegarde = QUIZ.questions;
    QUIZ.questions = Array.from({ length: 5 }, (_, n) => ({ id: `q${n}`, question: "?", choix: ["a", "b"], bonne: 1 }));
    expect(corriger({ q0: 1, q1: 1, q2: 1, q3: 1, q4: 0 })).toMatchObject({ score: 4, total: 5, reussi: true });
    expect(corriger({ q0: 1, q1: 1, q2: 1, q3: 0, q4: 0 })).toMatchObject({ score: 3, reussi: false });
    QUIZ.questions = sauvegarde;
  });
  it("sans question, personne ne réussit", () => {
    const sauvegarde = QUIZ.questions;
    QUIZ.questions = [];
    expect(corriger({}).reussi).toBe(false);
    QUIZ.questions = sauvegarde;
  });
});
