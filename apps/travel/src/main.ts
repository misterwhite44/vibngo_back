import 'reflect-metadata';
import { bootstrapService, loadDevEnv } from '@triply/common';

loadDevEnv();
// Import dynamique : le module lit l'environnement à son chargement.
const { AppModule } = await import('./app.module.js');
await bootstrapService(AppModule, 'Travel', Number(process.env.TRAVEL_PORT ?? 3002));
