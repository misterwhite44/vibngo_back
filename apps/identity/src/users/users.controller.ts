import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, Delete, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '@triply/common';
import { SubmitQuestionnaireDto, UpdateMeDto, UpdateSettingsDto } from './users.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('users')
@Controller('users/me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  me(@CurrentUser() user: AuthUser) {
    return this.users.me(user.id);
  }

  @Patch()
  update(@CurrentUser() user: AuthUser, @Body() body: UpdateMeDto) {
    return this.users.updateMe(user.id, body);
  }

  @Delete()
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser) {
    await this.users.deleteMe(user.id);
  }

  @Get('questionnaire')
  questionnaire() {
    return this.users.questionnaire();
  }

  @Post('questionnaire')
  @HttpCode(200)
  submit(@CurrentUser() user: AuthUser, @Body() body: SubmitQuestionnaireDto) {
    return this.users.submitQuestionnaire(user.id, body.answers);
  }

  @Get('type')
  type(@CurrentUser() user: AuthUser) {
    return this.users.type(user.id);
  }

  @Get('settings')
  settings(@CurrentUser() user: AuthUser) {
    return this.users.settings(user.id);
  }

  @Patch('settings')
  updateSettings(@CurrentUser() user: AuthUser, @Body() body: UpdateSettingsDto) {
    return this.users.updateSettings(user.id, body);
  }
}
