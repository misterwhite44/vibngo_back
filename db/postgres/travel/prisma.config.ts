// Configuration Prisma 7 du schéma travel.
// DATABASE_URL : URL du rôle triply_travel (directe, sans -pooler) avec ?schema=travel.
// En dev elle vient de TRAVEL_DATABASE_URL_DIRECT dans .env (voir doc/infra/bases-de-donnees.md).
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: './schema.prisma',
  migrations: {
    path: './migrations',
  },
  datasource: {
    // Pas de env() : `prisma generate` (build des microservices) n'a pas besoin de la base.
    // migrate deploy échoue toujours clairement si DATABASE_URL manque.
    url: process.env.DATABASE_URL ?? '',
  },
});
