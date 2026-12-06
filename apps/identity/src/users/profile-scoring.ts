/**
 * Calcul du profil voyageur à partir du questionnaire.
 *
 * PROVISOIRE : le barème n'est pas arrêté (doc/api/postgres/mcd-mld.md, « Ce qui reste à
 * trancher », ticket User_type). Cette version tient en deux règles simples, isolées ici
 * pour être remplacées sans toucher au reste :
 *
 * 1. Score d'un axe (0..100) = moyenne pondérée des réponses de ses questions, une réponse
 *    1..5 valant 0..100 (inversée si `reverseScored`).
 * 2. Type dominant = le type dont la moyenne des axes associés est la plus haute
 *    (égalité : ordre de TYPE_AXES).
 */
export const TYPE_AXES: Record<string, string[]> = {
  explorateur: ['decouverte', 'intensite'],
  epicurien: ['confort', 'urbanite'],
  sociable: ['social', 'intensite'],
  connecteur: ['social', 'planification'],
};

export interface ScoredAnswer {
  axisCode: string;
  value: number;
  weight: number;
  reverseScored: boolean;
}

export function axisScores(answers: ScoredAnswer[], axes: string[]): Record<string, number> {
  const sums = new Map<string, { total: number; weight: number }>();
  for (const a of answers) {
    const v = a.reverseScored ? 6 - a.value : a.value;
    const s = sums.get(a.axisCode) ?? { total: 0, weight: 0 };
    s.total += ((v - 1) / 4) * 100 * a.weight;
    s.weight += a.weight;
    sums.set(a.axisCode, s);
  }
  const scores: Record<string, number> = {};
  for (const axis of axes) {
    const s = sums.get(axis);
    // Axe sans question : neutre
    scores[axis] = s && s.weight > 0 ? Math.round((s.total / s.weight) * 100) / 100 : 50;
  }
  return scores;
}

export function dominantType(scores: Record<string, number>, activeTypes: string[]): string {
  let best = activeTypes[0];
  let bestScore = -1;
  for (const [type, axes] of Object.entries(TYPE_AXES)) {
    if (!activeTypes.includes(type)) continue;
    const score = axes.reduce((sum, a) => sum + (scores[a] ?? 50), 0) / axes.length;
    if (score > bestScore) {
      best = type;
      bestScore = score;
    }
  }
  return best;
}
