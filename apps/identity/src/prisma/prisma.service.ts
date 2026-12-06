import { Global, Injectable, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { requireEnv } from '@triply/common';
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * Client Prisma du schéma identity (doc/api/postgres/orm.md). Le schéma PostgreSQL est
 * choisi par `?schema=identity` dans l'URL ; le rôle triply_identity ne voit que lui.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const url = new URL(requireEnv('IDENTITY_DATABASE_URL'));
    const schema = url.searchParams.get('schema') ?? 'identity';
    super({ adapter: new PrismaPg({ connectionString: url.toString() }, { schema }) });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
