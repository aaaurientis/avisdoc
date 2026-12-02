// Quiz des requérants — SERVEUR UNIQUEMENT (les bonnes réponses ne doivent pas partir dans
// le navigateur : le portail reçoit les questions sans réponse, la correction se fait ici).
//
// Source : « AvisDoc - QUIZZ post formation en 5 questions » (07/10/2026), 2 points par
// question. Une question à plusieurs bonnes réponses n'est juste que si la sélection est
// exactement la bonne (toutes les bonnes cochées, aucune mauvaise).
// Une liste vide met l'étape « Quiz » « en préparation » et ne bloque pas le contrat.

export interface QuestionQuiz {
  /** Identifiant stable (sert à enregistrer les réponses). */
  id: string;
  question: string;
  choix: string[];
  /** Index (à partir de 0) des bonnes réponses dans `choix` ; plusieurs = cases à cocher. */
  bonnes: number[];
}

export const QUIZ: { questions: QuestionQuiz[]; seuilPourcent: number } = {
  questions: [
    {
      id: "objectif-depistage",
      question: "Quel est l'objectif principal du dépistage dermatologique en entreprise ou en collectivité locale ?",
      choix: [
        "Diagnostiquer un cancer de la peau",
        "Identifier les lésions suspectes et orienter si besoin",
        "Rassurer les patients sur leur santé",
      ],
      bonnes: [1],
    },
    {
      id: "plateforme-avisdoc",
      question: "À quoi sert la plateforme AvisDoc ?",
      choix: [
        "À envoyer des photos médicales à l'Assurance Maladie",
        "À échanger entre infirmiers",
        "À constituer un fichier de photos",
        "À transmettre un avis à distance à un dermatologue",
      ],
      bonnes: [3],
    },
    {
      id: "abcde-b",
      question: "Que signifie la lettre « B » dans la règle ABCDE ?",
      choix: ["Bénignité", "Bord", "Brillance"],
      bonnes: [1],
    },
    {
      id: "photo-bonne-pratique",
      question:
        "Laquelle des propositions suivantes correspond à une bonne pratique pour réaliser une photographie destinée à la télé-expertise en dermatologie ?",
      choix: [
        "Prendre la photo en lumière naturelle, sans ombre portée, à une distance adaptée",
        "Utiliser le zoom numérique du smartphone pour isoler la lésion",
        "Appliquer un filtre pour améliorer la lisibilité de la lésion",
      ],
      bonnes: [0],
    },
    {
      id: "facteurs-risque",
      question:
        "Parmi les propositions suivantes, lesquelles sont considérées comme des facteurs de risque ou des éléments favorisant l'apparition d'un cancer cutané ? (Cochez toutes les réponses exactes)",
      choix: [
        "Phototype clair avec tendance aux coups de soleil",
        "Stress chronique prolongé",
        "Exposition solaire intermittente mais intense (vacances ensoleillées 1 à 2 fois/an)",
        "Carence en vitamine D diagnostiquée",
        "Présence de nombreux nævus (> 50)",
        "Antécédents familiaux de mélanome",
        "Consommation régulière d'alcool",
      ],
      bonnes: [0, 2, 4, 5],
    },
  ],
  /** Score minimum pour réussir, en pourcentage de bonnes réponses (80 % = 4 sur 5). */
  seuilPourcent: 80,
};

export const quizEnLigne = () => QUIZ.questions.length > 0;

/** Les questions sans les réponses, pour le portail (multiple = cases à cocher). */
export const questionsPubliques = () =>
  QUIZ.questions.map(({ id, question, choix, bonnes }) => ({ id, question, choix, multiple: bonnes.length > 1 }));

/** Sélection d'une réponse : un index (choix unique) ou une liste d'index (choix multiples). */
function selection(v: unknown): number[] {
  const liste = Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v];
  return [...new Set(liste.map(Number).filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);
}

export function estJuste(q: QuestionQuiz, reponse: unknown): boolean {
  const choisie = selection(reponse);
  const attendue = [...q.bonnes].sort((a, b) => a - b);
  return choisie.length === attendue.length && choisie.every((n, k) => n === attendue[k]);
}

/** Corrige une copie : { idQuestion: index | index[] }. */
export function corriger(reponses: Record<string, unknown>) {
  const total = QUIZ.questions.length;
  const score = QUIZ.questions.filter((q) => estJuste(q, reponses?.[q.id])).length;
  const reussi = total > 0 && (score / total) * 100 >= QUIZ.seuilPourcent;
  return { score, total, reussi, seuilPourcent: QUIZ.seuilPourcent };
}
