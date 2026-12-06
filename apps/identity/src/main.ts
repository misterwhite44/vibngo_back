import 'reflect-metadata';
import { bootstrapService, loadDevEnv } from '@triply/common';

loadDevEnv();
// Import dynamique : le module lit l'environnement à son chargement.
const { AppModule } = await import('./app.module.js');
await bootstrapService(
  AppModule,
  'Identity',
  Number(process.env.IDENTITY_PORT ?? 3001),
  'Comptes, authentification, profil voyageur, réglages et notifications (schéma PostgreSQL identity).',
);
