import { Body, Controller, Post, Res } from '@nestjs/common';
import { Internal } from '@triply/common';
import type { Response } from 'express';
import { CreateTripDto } from '../trips/trips.dto.js';
import { TripsService } from '../trips/trips.service.js';

/**
 * Routes entre microservices (jeton de service, jamais exposées par la gateway).
 *
 * `POST /internal/trips` : IA y persiste une proposition quand l'utilisateur appelle
 * `POST /trips/generate/:proposalId/confirm` (IA n'écrit jamais dans le schéma travel).
 * 201 si le voyage est créé, 200 s'il existait déjà pour ce `proposalId`.
 */
@Internal()
@Controller('internal')
export class InternalController {
  constructor(private readonly trips: TripsService) {}

  @Post('trips')
  async create(@Body() dto: CreateTripDto, @Res({ passthrough: true }) res: Response) {
    const { created, trip } = await this.trips.createFromProposal(dto);
    res.status(created ? 201 : 200);
    return { trip };
  }
}
