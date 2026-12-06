import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { Internal } from '@triply/common';
import { UsersService } from '../users/users.service.js';

/**
 * Routes entre microservices (jeton de service, jamais exposées par la gateway).
 * IA et Travel lisent le profil voyageur ici plutôt que dans la table (microservices.md).
 */
@Internal()
@Controller('internal/users')
export class InternalController {
  constructor(private readonly users: UsersService) {}

  @Get(':userId/type')
  type(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.users.type(userId);
  }
}
