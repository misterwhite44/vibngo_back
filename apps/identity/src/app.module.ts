import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuthGuard, RedisCoreModule, requireEnv } from '@triply/common';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { SessionsService } from './auth/sessions.service.js';
import { InternalController } from './internal/internal.controller.js';
import { NotificationsController } from './notifications/notifications.controller.js';
import { PrismaModule } from './prisma/prisma.service.js';
import { UsersController } from './users/users.controller.js';
import { UsersService } from './users/users.service.js';

@Module({
  imports: [
    PrismaModule,
    RedisCoreModule.forRoot(requireEnv('REDIS_CORE_URL')),
    JwtModule.register({
      global: true,
      secret: requireEnv('JWT_ACCESS_SECRET'),
      signOptions: { issuer: 'triply-identity' },
      verifyOptions: { issuer: 'triply-identity' },
    }),
  ],
  controllers: [AuthController, UsersController, NotificationsController, InternalController],
  providers: [AuthService, SessionsService, UsersService, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
