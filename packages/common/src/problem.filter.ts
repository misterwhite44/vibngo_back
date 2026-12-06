import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiProblem } from './problem.js';
import { CORRELATION_HEADER } from './correlation.js';

const TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

const DEFAULT_CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  422: 'validation_failed',
  429: 'rate_limited',
  503: 'dependency_unavailable',
  504: 'timeout',
};

/** Erreur Prisma connue, sans dépendre d'un client généré précis. */
interface PrismaKnownError {
  name: string;
  code: string;
  meta?: Record<string, unknown>;
}

const isPrismaKnownError = (e: unknown): e is PrismaKnownError =>
  typeof e === 'object' &&
  e !== null &&
  (e as { name?: string }).name === 'PrismaClientKnownRequestError' &&
  typeof (e as { code?: unknown }).code === 'string';

/**
 * Transforme toute exception en `application/problem+json`
 * `{ type, title, status, detail, code, retryable, correlationId }`.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ProblemDetails');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const correlationId =
      (req.headers[CORRELATION_HEADER] as string | undefined) ?? res.getHeader(CORRELATION_HEADER);

    let status = HttpStatus.INTERNAL_SERVER_ERROR as number;
    let code: string | undefined;
    let detail = 'Erreur interne';
    let retryable = false;
    let extra: Record<string, unknown> = {};

    if (exception instanceof ApiProblem) {
      status = exception.getStatus();
      code = exception.code;
      detail = exception.message;
      retryable = exception.retryable;
      extra = exception.extra;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'object' && body !== null) {
        const b = body as { message?: unknown; errors?: unknown };
        detail = Array.isArray(b.message) ? b.message.join(' ; ') : String(b.message ?? exception.message);
        if (b.errors) extra = { errors: b.errors };
      } else {
        detail = String(body);
      }
    } else if (isPrismaKnownError(exception)) {
      // P2025 : enregistrement introuvable ; P2002 : unicité ; P2003 : clé étrangère.
      if (exception.code === 'P2025') {
        status = 404;
        detail = 'Ressource introuvable';
      } else if (exception.code === 'P2002') {
        status = 409;
        code = 'already_exists';
        detail = 'Cette ressource existe déjà';
      } else if (exception.code === 'P2003') {
        status = 422;
        code = 'invalid_reference';
        detail = 'Une référence pointe vers une ressource inexistante';
      } else {
        this.logger.error(exception);
      }
    } else {
      this.logger.error(exception instanceof Error ? exception.stack : exception);
    }

    if (status >= 500 && status !== 503 && status !== 504) {
      detail = 'Erreur interne';
    }

    res
      .status(status)
      .type('application/problem+json')
      .json({
        type: 'about:blank',
        title: TITLES[status] ?? 'Error',
        status,
        detail,
        code: code ?? DEFAULT_CODES[status] ?? 'internal_error',
        retryable: retryable || status === 503 || status === 504,
        correlationId,
        ...extra,
      });
  }
}
