import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Erreur métier au format application/problem+json (conventions.md).
 * `code` est stable et lisible par le front ; `detail` est pour l'humain.
 */
export class ApiProblem extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    detail: string,
    readonly retryable = false,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(detail, status);
  }
}

export const notFound = (what: string) =>
  new ApiProblem(HttpStatus.NOT_FOUND, 'not_found', `${what} introuvable`);

export const unprocessable = (code: string, detail: string, extra: Record<string, unknown> = {}) =>
  new ApiProblem(HttpStatus.UNPROCESSABLE_ENTITY, code, detail, false, extra);

export const conflict = (code: string, detail: string) =>
  new ApiProblem(HttpStatus.CONFLICT, code, detail);

export const unauthorized = (code = 'unauthenticated', detail = 'Authentification requise') =>
  new ApiProblem(HttpStatus.UNAUTHORIZED, code, detail);

export const forbidden = (code = 'forbidden', detail = 'Action non autorisée') =>
  new ApiProblem(HttpStatus.FORBIDDEN, code, detail);

export const unavailable = (detail: string) =>
  new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, 'dependency_unavailable', detail, true);
