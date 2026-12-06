-- Écrit à la main (index partiel, que Prisma ne sait pas déclarer).
-- Une proposition d'itinéraire (Redis) ne devient qu'un seul voyage : la confirmation est
-- idempotente sur proposal_id (doc/api/redis/schemas.md), même en cas de double appel concurrent.
CREATE UNIQUE INDEX "trips_proposal_key" ON "trips" ("proposal_id") WHERE "proposal_id" IS NOT NULL;
