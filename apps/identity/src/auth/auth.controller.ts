import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentUser, notFound, Public, type AuthUser } from '@triply/common';
import { LoginDto, RefreshDto, RegisterDto } from './auth.dto.js';
import { AuthService } from './auth.service.js';
import { SessionsService } from './sessions.service.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
  ) {}

  @Public()
  @Post('register')
  register(@Body() body: RegisterDto) {
    return this.auth.register(body.email, body.password);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() body: LoginDto) {
    return this.auth.login(body.email, body.password);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() body: RefreshDto) {
    return this.sessions.refresh(body.refreshToken);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@CurrentUser() user: AuthUser) {
    await this.sessions.revokeToken(user.tokenId, user.tokenExp);
    await this.sessions.close(user.id, user.sessionId);
  }

  @Get('sessions')
  async listSessions(@CurrentUser() user: AuthUser) {
    return { sessions: await this.sessions.list(user.id, user.sessionId) };
  }

  @Delete('sessions/:sessionId')
  @HttpCode(204)
  async closeSession(@CurrentUser() user: AuthUser, @Param('sessionId', ParseUUIDPipe) sid: string) {
    if (!(await this.sessions.close(user.id, sid))) throw notFound('Session');
  }

  @Delete('sessions')
  @HttpCode(204)
  async closeAll(@CurrentUser() user: AuthUser) {
    await this.sessions.revokeToken(user.tokenId, user.tokenExp);
    await this.sessions.closeAll(user.id);
  }
}
