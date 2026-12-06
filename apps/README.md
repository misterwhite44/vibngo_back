# Microservices NestJS adossés à PostgreSQL

Implémentation de l'API décrite dans [`doc/api/postgres/`](../doc/api/postgres/)
(`endpoints.md`, `schemas.md`) avec les conventions de [`conventions.md`](../conventions.md) et
l'ORM choisi dans [`orm.md`](../doc/api/postgres/orm.md) (Prisma 7).

| Dossier | Microservice | Port (dev) | Schéma PostgreSQL | Redis |
|---|---|---|---|---|
| [`identity/`](identity/) | Identity : auth, compte, profil voyageur, réglages, notifications | 3001 | `identity` | sessions, révocations, événement `user.deleted` |
| [`travel/`](travel/) | Travel : catalogue, itinéraires, carnet, favoris, avis | 3002 | `travel` | consomme `user.deleted` |
| [`../packages/common/`](../packages/common/) | Code partagé : erreurs problem+json, garde JWT, pagination, Redis | — | — | — |

Le microservice **IA** (génération d'itinéraire, chatbot) n'est pas ici : il ne possède aucune
donnée PostgreSQL (`doc/services/microservices.md`). Les routes `/trips/generate/...` sont donc
les siennes ; à la confirmation d'une proposition il appelle `POST /internal/trips` de Travel.

## Lancer en local

Prérequis : Node.js 22.22+ (ou 24), Docker Desktop, et les bases de dev démarrées
([`doc/infra/demarrage.md`](../doc/infra/demarrage.md)).

```bash
cp .env.example .env        # si ce n'est pas déjà fait (contient aussi les variables des services)
docker compose up -d        # bases + migrations
npm install                 # à la racine : installe tous les workspaces
npm run build               # génère les clients Prisma puis compile
npm run seed                # référentiels (types, axes, questionnaire) + catalogue de démo
npm run start:identity      # http://localhost:3001/api/v1
npm run start:travel        # http://localhost:3002/api/v1 (autre terminal)
```

Documentation Swagger (OpenAPI), une par service :

| Service | Swagger UI | Spec JSON |
|---|---|---|
| Identity | http://localhost:3001/api/docs | http://localhost:3001/api/docs-json |
| Travel | http://localhost:3002/api/docs | http://localhost:3002/api/docs-json |

Pour appeler une route protégée depuis Swagger : `POST /api/v1/auth/login` sur Identity, copier
`accessToken`, bouton **Authorize** (champ *bearer*). Les routes `internal` utilisent le champ
*service-token* (`INTERNAL_SERVICE_TOKEN` du `.env`). `SWAGGER_ENABLED=false` désactive la page.
Les corps et paramètres sont générés depuis les DTO ; les réponses sont décrites dans
[`doc/api/postgres/schemas.md`](../doc/api/postgres/schemas.md).

Chaque service lit le `.env` de la racine. Après un `git pull` qui touche un `schema.prisma` :
`npm run generate`.

## Tests

```bash
npm test                    # tests unitaires
npm run test:e2e            # bout en bout, contre les bases de dev (docker compose up -d + npm run seed)
```

Les tests e2e créent leurs propres comptes et voyages (identifiants aléatoires) et ne
suppriment rien d'autre. Ceux de Travel fabriquent les jetons eux-mêmes : Identity n'a pas
besoin de tourner.

## Choix d'implémentation

- **Base des routes `/api/v1`** (conventions.md ; `endpoints.md` écrit encore `/api`).
- **Pas encore de gateway.** Chaque service vérifie lui-même ce qu'elle vérifiera : signature
  et expiration du JWT, session ouverte et jeton non révoqué dans redis-core (`AuthGuard` de
  `@triply/common`). Le jour où la gateway arrive, la garde se remplace par la lecture de
  l'identité qu'elle transmet.
- **Jetons.** Accès : JWT HS256 de 15 min (`sub`, `sid`, `jti`). Refresh : `<sid>.<secret>`
  opaque, seul son SHA-256 est en Redis ; il tourne à chaque `/auth/refresh` et présenter un
  ancien refresh ferme la session. Routes de sessions de `doc/api/redis/` incluses
  (`GET/DELETE /auth/sessions`).
- **Routes internes** (`/internal/...`) : en-tête `X-Service-Token` = `INTERNAL_SERVICE_TOKEN`.
  `GET /internal/users/:id/type` (Identity) et `POST /internal/trips` (Travel, idempotent sur
  `proposalId`, garanti en base par l'index unique `trips_proposal_key`).
- **`user.deleted`** : Identity écrit dans le Redis Stream `events:user.deleted`, Travel le lit
  avec un groupe de consommateurs et purge `trips`, `trip_travelers`, `favorites`, `reviews`,
  `journal_entries`, `journal_exports`, `activity_media`. Un message n'est acquitté qu'après la
  purge : un Travel arrêté rattrape au redémarrage.
- **Accès aux voyages** : propriétaire et invités (`trip_travelers`) lisent et modifient les
  étapes, réservations et le carnet ; seul le propriétaire modifie ou supprime le voyage. Pour
  tout autre utilisateur, le voyage n'existe pas (404).
- **Pagination** `?limit=&cursor=` sur toutes les listes qui peuvent grandir ; `nextCursor` dans
  la réponse quand il y a une suite.

## Ce qui reste ouvert

- **Barème du profil voyageur** : formule provisoire isolée dans
  [`identity/src/users/profile-scoring.ts`](identity/src/users/profile-scoring.ts) (le MLD la
  laisse au ticket `User_type`).
- **Export PDF du carnet** : la demande est enregistrée (`journal_exports`, réponse 202), le
  worker qui produit le PDF reste à écrire avec la Queue.
- **Idempotency-Key**, rate limit, cache des fiches (redis-cache) : pas encore branchés.
- **Dockerfiles** des services et leur place dans `docker-compose.yml`.
- **`?city=`** prend l'id de la ville et **`?country=`** le code ISO (FR, IT) : à confirmer
  avec le front.
