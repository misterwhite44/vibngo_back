/**
 * Seed de démo du catalogue Travel : pays, villes, destinations, catégories, activités.
 * Rejouable (upsert). Lancer avec les bases de dev démarrées :
 *   npm run seed -w @triply/travel
 *
 * Données d'exemple pour le développement, pas un vrai catalogue.
 */
import 'reflect-metadata';
import { loadDevEnv } from '@triply/common';

loadDevEnv();
const { PrismaService } = await import('./prisma/prisma.service.js');
const prisma = new PrismaService();

const CATEGORIES = [
  { code: 'museum', label: 'Musée' },
  { code: 'monument', label: 'Monument' },
  { code: 'restaurant', label: 'Restaurant' },
  { code: 'nightlife', label: 'Sortie' },
  { code: 'outdoor', label: 'Plein air' },
  { code: 'hotel', label: 'Hôtel', isAccommodation: true },
];

type Activity = {
  name: string;
  category: string;
  price?: string;
  profiles: string[];
  lat?: number;
  lng?: number;
  description?: string;
};
type Destination = { name: string; description: string; popularity: number; activities: Activity[] };
type City = { name: string; lat: number; lng: number; timezone: string; destinations: Destination[] };

const CATALOG: { code: string; name: string; cities: City[] }[] = [
  {
    code: 'FR',
    name: 'France',
    cities: [
      {
        name: 'Paris', lat: 48.8566, lng: 2.3522, timezone: 'Europe/Paris',
        destinations: [
          {
            name: 'Le Marais', popularity: 92, description: 'Quartier historique, galeries et ruelles pavées.',
            activities: [
              { name: 'Musée Picasso', category: 'museum', price: '€€', profiles: ['explorateur'], lat: 48.8598, lng: 2.3624 },
              { name: 'Place des Vosges', category: 'monument', profiles: ['explorateur', 'epicurien'], lat: 48.8556, lng: 2.3655 },
              { name: 'Bistrot du Marais', category: 'restaurant', price: '€€', profiles: ['epicurien', 'sociable'] },
            ],
          },
          {
            name: 'Montmartre', popularity: 88, description: 'La butte, ses artistes et sa vue sur Paris.',
            activities: [
              { name: 'Basilique du Sacré-Cœur', category: 'monument', profiles: ['explorateur'], lat: 48.8867, lng: 2.3431 },
              { name: 'Cabaret de la Butte', category: 'nightlife', price: '€€€', profiles: ['sociable', 'connecteur'] },
              { name: 'Hôtel des Artistes', category: 'hotel', price: '€€€', profiles: ['epicurien'] },
            ],
          },
        ],
      },
      {
        name: 'Lyon', lat: 45.764, lng: 4.8357, timezone: 'Europe/Paris',
        destinations: [
          {
            name: 'Vieux Lyon', popularity: 75, description: 'Traboules Renaissance et bouchons lyonnais.',
            activities: [
              { name: 'Bouchon des Canuts', category: 'restaurant', price: '€€', profiles: ['epicurien', 'sociable'] },
              { name: 'Basilique de Fourvière', category: 'monument', profiles: ['explorateur'], lat: 45.7623, lng: 4.8227 },
            ],
          },
        ],
      },
      {
        name: 'Marseille', lat: 43.2965, lng: 5.3698, timezone: 'Europe/Paris',
        destinations: [
          {
            name: 'Calanques', popularity: 81, description: 'Criques et falaises entre Marseille et Cassis.',
            activities: [
              { name: 'Randonnée à Sormiou', category: 'outdoor', profiles: ['explorateur'], lat: 43.2096, lng: 5.4187 },
              { name: 'Kayak dans les calanques', category: 'outdoor', price: '€€', profiles: ['explorateur', 'sociable'] },
            ],
          },
        ],
      },
    ],
  },
  {
    code: 'IT',
    name: 'Italie',
    cities: [
      {
        name: 'Rome', lat: 41.9028, lng: 12.4964, timezone: 'Europe/Rome',
        destinations: [
          {
            name: 'Trastevere', popularity: 85, description: 'Ruelles animées et trattorias.',
            activities: [
              { name: 'Trattoria da Enzo', category: 'restaurant', price: '€€', profiles: ['epicurien'] },
              { name: 'Basilique Santa Maria', category: 'monument', profiles: ['explorateur'] },
              { name: 'Apéritivo Piazza', category: 'nightlife', price: '€', profiles: ['sociable', 'connecteur'] },
            ],
          },
        ],
      },
    ],
  },
  {
    code: 'ES',
    name: 'Espagne',
    cities: [
      {
        name: 'Barcelone', lat: 41.3874, lng: 2.1686, timezone: 'Europe/Madrid',
        destinations: [
          {
            name: 'Barri Gòtic', popularity: 87, description: 'Le cœur médiéval de Barcelone.',
            activities: [
              { name: 'Cathédrale de Barcelone', category: 'monument', profiles: ['explorateur'] },
              { name: 'Tapas del Born', category: 'restaurant', price: '€€', profiles: ['epicurien', 'sociable'] },
            ],
          },
        ],
      },
    ],
  },
];

for (const c of CATEGORIES) {
  const data = { label: c.label, isAccommodation: c.isAccommodation ?? false };
  await prisma.activityCategory.upsert({ where: { code: c.code }, create: { code: c.code, ...data }, update: data });
}

let activities = 0;
for (const country of CATALOG) {
  const ctry = await prisma.country.upsert({
    where: { code: country.code },
    create: { code: country.code, name: country.name },
    update: { name: country.name },
  });
  for (const city of country.cities) {
    const cityData = { latitude: city.lat, longitude: city.lng, timezone: city.timezone };
    const c = await prisma.city.upsert({
      where: { countryId_name: { countryId: ctry.id, name: city.name } },
      create: { countryId: ctry.id, name: city.name, ...cityData },
      update: cityData,
    });
    for (const dest of city.destinations) {
      const destData = { description: dest.description, popularityScore: dest.popularity };
      const d = await prisma.destination.upsert({
        where: { cityId_name: { cityId: c.id, name: dest.name } },
        create: { cityId: c.id, name: dest.name, ...destData },
        update: destData,
      });
      for (const a of dest.activities) {
        const data = {
          categoryCode: a.category,
          priceRange: a.price ?? null,
          latitude: a.lat ?? null,
          longitude: a.lng ?? null,
          description: a.description ?? null,
        };
        const existing = await prisma.activity.findFirst({ where: { destinationId: d.id, name: a.name } });
        const act = existing
          ? await prisma.activity.update({ where: { id: existing.id }, data })
          : await prisma.activity.create({ data: { destinationId: d.id, name: a.name, ...data } });
        await prisma.activityRecommendedProfile.deleteMany({ where: { activityId: act.id } });
        await prisma.activityRecommendedProfile.createMany({
          data: a.profiles.map((travelerTypeCode) => ({ activityId: act.id, travelerTypeCode })),
        });
        activities++;
      }
    }
  }
}

console.log(`travel : ${CATEGORIES.length} catégories, ${CATALOG.length} pays, ${activities} activités`);
await prisma.$disconnect();
