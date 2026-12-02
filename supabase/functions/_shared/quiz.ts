// Quiz des requérants — SERVEUR UNIQUEMENT (les bonnes réponses ne doivent pas partir dans
// le navigateur : le portail reçoit les questions sans réponse, la correction se fait ici).
//
// Questions PROVISOIRES (test du parcours) : à remplacer par les questions fournies par
// AvisDoc. Une liste vide met l'étape « Quiz » « en préparation » et ne bloque pas le contrat.

export interface QuestionQuiz {
  /** Identifiant stable (sert à enregistrer les réponses). */
  id: string;
  question: string;
  choix: string[];
  /** Index (à partir de 0) de la bonne réponse dans `choix`. */
  bonne: number;
}

export const QUIZ: { questions: QuestionQuiz[]; seuilPourcent: number } = {
  questions: [
    {
      id: "test-1",
      question: "Sur quelle plateforme les dossiers de téléexpertise sont-ils transmis ?",
      choix: ["Par e-mail", "Sur app.avisdoc.fr", "Par courrier"],
      bonne: 1,
    },
    {
      id: "test-2",
      question: "Que faut-il remplir à la fin de chaque journée programmée ?",
      choix: ["Le compte rendu de la journée", "Rien", "Un nouveau contrat"],
      bonne: 0,
    },
    {
      id: "test-3",
      question: "Combien de temps une attestation URSSAF est-elle valable ?",
      choix: ["1 mois", "6 mois", "5 ans"],
      bonne: 1,
    },
  ],
  /** Score minimum pour réussir, en pourcentage de bonnes réponses. */
  seuilPourcent: 80,
};

export const quizEnLigne = () => QUIZ.questions.length > 0;

/** Les questions sans les réponses, pour le portail. */
export const questionsPubliques = () => QUIZ.questions.map(({ id, question, choix }) => ({ id, question, choix }));

/** Corrige une copie : { idQuestion: indexChoisi }. */
export function corriger(reponses: Record<string, unknown>) {
  const total = QUIZ.questions.length;
  const score = QUIZ.questions.filter((q) => Number(reponses?.[q.id]) === q.bonne).length;
  const reussi = total > 0 && (score / total) * 100 >= QUIZ.seuilPourcent;
  return { score, total, reussi, seuilPourcent: QUIZ.seuilPourcent };
}
