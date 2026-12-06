import { Injectable } from '@nestjs/common';
import { requireEnv, SERVICE_TOKEN_HEADER, unavailable } from '@triply/common';

/** Appels synchrones vers Identity (routes /internal, jeton de service). */
@Injectable()
export class IdentityClient {
  private readonly baseUrl = requireEnv('IDENTITY_URL');

  /** Type voyageur dominant, ou null si le questionnaire n'est pas rempli. */
  async dominantType(userId: string): Promise<string | null> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/v1/internal/users/${userId}/type`, {
        headers: { [SERVICE_TOKEN_HEADER]: requireEnv('INTERNAL_SERVICE_TOKEN') },
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      throw unavailable('Identity ne répond pas');
    }
    if (res.status === 404) return null;
    if (!res.ok) throw unavailable(`Identity a répondu ${res.status}`);
    const body = (await res.json()) as { dominantType: string };
    return body.dominantType;
  }
}
