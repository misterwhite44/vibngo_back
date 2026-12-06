import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '@triply/common';
import { CreateBookingDto, TripsQuery, UpdateStepDto, UpdateTripDto } from './trips.dto.js';
import { TripsService } from './trips.service.js';

@ApiTags('trips')
@Controller('trips')
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() q: TripsQuery) {
    return this.trips.list(user.id, q, false);
  }

  /** Déclarée avant `:id` pour ne pas être prise pour un identifiant. */
  @Get('history')
  history(@CurrentUser() user: AuthUser, @Query() q: TripsQuery) {
    return this.trips.list(user.id, q, true);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.trips.detail(id, user.id);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateTripDto) {
    return this.trips.update(id, user.id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.trips.remove(id, user.id);
  }

  @Patch(':id/steps/:stepId')
  updateStep(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('stepId', ParseUUIDPipe) stepId: string,
    @Body() body: UpdateStepDto,
  ) {
    return this.trips.updateStep(id, stepId, user.id, body);
  }

  @Delete(':id/steps/:stepId')
  @HttpCode(204)
  async removeStep(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('stepId', ParseUUIDPipe) stepId: string,
  ) {
    await this.trips.removeStep(id, stepId, user.id);
  }

  @Post(':id/bookings')
  addBooking(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: CreateBookingDto) {
    return this.trips.addBooking(id, user.id, body);
  }
}
