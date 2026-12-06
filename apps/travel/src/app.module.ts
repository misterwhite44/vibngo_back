import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuthGuard, RedisCoreModule, requireEnv } from '@triply/common';
import { CatalogController } from './catalog/catalog.controller.js';
import { CatalogService } from './catalog/catalog.service.js';
import { IdentityClient } from './catalog/identity.client.js';
import { UserDeletedConsumer } from './events/user-deleted.consumer.js';
import { FavoritesController } from './favorites/favorites.controller.js';
import { InternalController } from './internal/internal.controller.js';
import { JournalController } from './journal/journal.controller.js';
import { PrismaModule } from './prisma/prisma.service.js';
import { ReviewsController } from './reviews/reviews.controller.js';
import { TripAccess } from './trips/trip-access.js';
import { TripsController } from './trips/trips.controller.js';
import { TripsService } from './trips/trips.service.js';

@Module({
  imports: [
    PrismaModule,
    RedisCoreModule.forRoot(requireEnv('REDIS_CORE_URL')),
    // Travel ne fait que vérifier les jetons émis par Identity
    JwtModule.register({
      global: true,
      secret: requireEnv('JWT_ACCESS_SECRET'),
      verifyOptions: { issuer: 'triply-identity' },
    }),
  ],
  controllers: [
    CatalogController,
    TripsController,
    JournalController,
    FavoritesController,
    ReviewsController,
    InternalController,
  ],
  providers: [
    CatalogService,
    IdentityClient,
    TripsService,
    TripAccess,
    UserDeletedConsumer,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
