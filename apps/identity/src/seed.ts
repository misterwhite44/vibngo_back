/**
 * Seed des référentiels d'Identity : types voyageur, axes, questionnaire.
 * Rejouable (upsert). Lancer avec les bases de dev démarrées :
 *   npm run seed -w @triply/identity
 *
 * Les libellés sont une première version, à valider avec l'équipe produit.
 */
import 'reflect-metadata';
import { loadDevEnv } from '@triply/common';

loadDevEnv();
const { PrismaService } = await import('./prisma/prisma.service.js');
const prisma = new PrismaService();

const TYPES = [
  { code: 'explorateur', label: 'Explorateur', description: 'Sort des sentiers battus, enchaîne les découvertes.' },
  { code: 'epicurien', label: 'Épicurien', description: 'Voyage pour le confort, la table et les bonnes adresses.' },
  { code: 'sociable', label: 'Sociable', description: 'Voyage pour les rencontres et l’ambiance.' },
  { code: 'connecteur', label: 'Connecteur', description: 'Organise, rassemble et fait voyager le groupe.' },
];

const AXES = [
  { code: 'urbanite', label: 'Urbanité', position: 1 },
  { code: 'intensite', label: 'Intensité', position: 2 },
  { code: 'planification', label: 'Planification', position: 3 },
  { code: 'social', label: 'Social', position: 4 },
  { code: 'confort', label: 'Confort', position: 5 },
  { code: 'decouverte', label: 'Découverte', position: 6 },
];

const QUESTIONS = [
  { code: 'city_over_nature', axis: 'urbanite', label: 'Je préfère une grande ville à la campagne.' },
  { code: 'quiet_places', axis: 'urbanite', label: 'Je cherche les endroits calmes, loin de la foule.', reverse: true },
  { code: 'packed_days', axis: 'intensite', label: 'J’aime les journées bien remplies, du matin au soir.' },
  { code: 'slow_travel', axis: 'intensite', label: 'Je prends mon temps, quitte à voir moins de choses.', reverse: true },
  { code: 'plan_ahead', axis: 'planification', label: 'Je prépare mon itinéraire en détail avant de partir.' },
  { code: 'improvise', axis: 'planification', label: 'J’aime improviser une fois sur place.', reverse: true },
  { code: 'meet_people', axis: 'social', label: 'Rencontrer des gens est une raison de voyager.' },
  { code: 'group_travel', axis: 'social', label: 'Je préfère voyager en groupe.' },
  { code: 'comfort_first', axis: 'confort', label: 'Le confort de l’hébergement compte beaucoup pour moi.' },
  { code: 'good_food', axis: 'confort', label: 'Je choisis mes étapes en fonction des bonnes tables.' },
  { code: 'off_beaten_track', axis: 'decouverte', label: 'Je cherche des lieux peu connus des touristes.' },
  { code: 'try_new_things', axis: 'decouverte', label: 'J’aime essayer des activités que je n’ai jamais faites.' },
];

for (const t of TYPES) {
  await prisma.travelerType.upsert({ where: { code: t.code }, create: t, update: t });
}
for (const a of AXES) {
  await prisma.profileAxis.upsert({ where: { code: a.code }, create: a, update: { label: a.label } });
}
let position = 1;
for (const q of QUESTIONS) {
  const data = {
    code: q.code,
    label: q.label,
    axisCode: q.axis,
    position: position++,
    reverseScored: q.reverse ?? false,
  };
  await prisma.questionnaireQuestion.upsert({ where: { code: q.code }, create: data, update: data });
}

console.log(`identity : ${TYPES.length} types, ${AXES.length} axes, ${QUESTIONS.length} questions`);
await prisma.$disconnect();
