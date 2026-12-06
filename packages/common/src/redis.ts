import { Global, Inject, Module, OnApplicationShutdown, type DynamicModule } from '@nestjs/common';
import { Redis } from 'ioredis';

export const REDIS_CORE = Symbol('REDIS_CORE');
export const InjectRedisCore = () => Inject(REDIS_CORE);

class RedisCloser implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CORE) private readonly redis: Redis) {}
  async onApplicationShutdown() {
    await this.redis.quit().catch(() => undefined);
  }
}

/**
 * Connexion à redis-core (sessions, révocations, événements) — doc/api/redis/orm.md.
 * Pas de file d'attente hors ligne : si Redis tombe, l'appel échoue vite (503).
 */
@Global()
@Module({})
export class RedisCoreModule {
  static forRoot(url: string): DynamicModule {
    return {
      module: RedisCoreModule,
      providers: [
        {
          provide: REDIS_CORE,
          useFactory: () =>
            new Redis(url, { lazyConnect: false, enableOfflineQueue: false, maxRetriesPerRequest: 1 }),
        },
        RedisCloser,
      ],
      exports: [REDIS_CORE],
    };
  }
}
