// Quiz des requérants — SERVEUR UNIQUEMENT (les bonnes réponses ne doivent pas partir dans
// le navigateur : le portail reçoit les questions sans réponse, la correction se fait ici).
//
// À REMPLIR avec les questions fournies par AvisDoc. Tant que la liste est vide, l'étape
// « Quiz » affiche « en préparation » et ne bloque pas le contrat.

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
    // { id: "q1", question: "…", choix: ["…", "…", "…"], bonne: 1 },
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
