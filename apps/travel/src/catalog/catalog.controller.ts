import { ApiTags } from '@nestjs/swagger';
import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '@triply/common';
import { ActivitiesQuery, DestinationsQuery } from './catalog.dto.js';
import { CatalogService } from './catalog.service.js';

@ApiTags('catalog')
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('destinations')
  destinations(@Query() q: DestinationsQuery) {
    return this.catalog.destinations(q);
  }

  @Get('destinations/:id')
  destination(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.destination(id);
  }

  @Get('destinations/:id/activities')
  activities(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ActivitiesQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.activitiesOf(id, q, user.id);
  }

  @Get('activities/:id')
  activity(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.activity(id);
  }
}
