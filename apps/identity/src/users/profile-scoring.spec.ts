import { axisScores, dominantType } from './profile-scoring.js';

const AXES = ['urbanite', 'intensite', 'planification', 'social', 'confort', 'decouverte'];

describe('profile scoring', () => {
  it('maps 1..5 answers to 0..100 and honours reverse scoring and weights', () => {
    const scores = axisScores(
      [
        { axisCode: 'social', value: 5, weight: 1, reverseScored: false },
        { axisCode: 'social', value: 1, weight: 3, reverseScored: true },
        { axisCode: 'confort', value: 1, weight: 1, reverseScored: false },
      ],
      AXES,
    );
    expect(scores.social).toBe(100);
    expect(scores.confort).toBe(0);
    expect(scores.urbanite).toBe(50);
  });

  it('picks the type whose axes score highest', () => {
    const scores = { urbanite: 10, intensite: 90, planification: 10, social: 20, confort: 10, decouverte: 95 };
    expect(dominantType(scores, ['explorateur', 'epicurien', 'sociable', 'connecteur'])).toBe('explorateur');
    expect(dominantType(scores, ['epicurien', 'sociable'])).toBe('sociable');
  });
});
