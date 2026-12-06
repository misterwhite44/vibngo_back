import { Logger, type INestApplication, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { correlationId } from './correlation.js';
import { ProblemDetailsFilter } from './problem.filter.js';
import { setupSwagger } from './swagger.js';
import { createValidationPipe } from './validation.js';

/** Préfixe, validation, erreurs et corrélation : identiques dans tous les microservices. */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api/v1');
  app.use(correlationId);
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();
  return app;
}

export async function bootstrapService(
  module: Type<unknown>,
  name: string,
  defaultPort: number,
  description = '',
) {
  const app = configureApp(await NestFactory.create(module));
  // Désactivable en prod : SWAGGER_ENABLED=false
  if (process.env.SWAGGER_ENABLED !== 'false') setupSwagger(app, name, description);
  const port = Number(process.env.PORT ?? defaultPort);
  await app.listen(port);
  new Logger(name).log(`écoute sur http://localhost:${port}/api/v1 — doc : http://localhost:${port}/api/docs`);
  return app;
}

/** Lit une variable d'environnement obligatoire. */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

/**
 * Dev : charge le `.env` de la racine du dépôt s'il existe (les variables déjà définies
 * gardent leur valeur). En prod, les variables viennent de l'environnement du conteneur.
 */
export function loadDevEnv(): void {
  for (const path of ['.env', '../.env', '../../.env']) {
    try {
      process.loadEnvFile(path);
      return;
    } catch {
      // fichier absent : on essaie le suivant
    }
  }
}
