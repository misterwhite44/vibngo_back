import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiProblem, conflict, unauthorized } from '@triply/common';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service.js';
import { SessionsService } from './sessions.service.js';

/** Empreinte factice : un email inconnu coûte autant qu'un mauvais mot de passe. */
const DUMMY_HASH = argon2.hash('triply-dummy-password', { type: argon2.argon2id });

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
  ) {}

  async register(email: string, password: string) {
    const existing = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existing) throw conflict('email_taken', 'Un compte existe déjà avec cet email');

    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const user = await this.prisma.user.create({
      data: { email: email.trim(), passwordHash, settings: { create: {} } },
      select: { id: true, email: true, createdAt: true },
    });
    return user;
  }

  async login(email: string, password: string) {
    const user = await this.prisma.user.findFirst({
      where: { email: { equals: email.trim(), mode: 'insensitive' } },
      select: { id: true, passwordHash: true, status: true },
    });
    const ok = await argon2.verify(user?.passwordHash ?? (await DUMMY_HASH), password).catch(() => false);
    if (!user || !ok || user.status === 'deleted') {
      throw unauthorized('invalid_credentials', 'Email ou mot de passe incorrect');
    }
    if (user.status === 'suspended') {
      throw new ApiProblem(HttpStatus.FORBIDDEN, 'account_suspended', 'Compte suspendu');
    }
    return this.sessions.open(user.id);
  }
}
