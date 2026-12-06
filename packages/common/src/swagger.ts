import { applyDecorators, type INestApplication } from '@nestjs/common';
import { ApiSecurity, ApiTags, DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export const SERVICE_TOKEN_SECURITY = 'service-token';

/** Contrôleur de routes `/internal/...` : documentées à part, avec le jeton de service. */
export const ApiInternal = () => applyDecorators(ApiTags('internal'), ApiSecurity(SERVICE_TOKEN_SECURITY));

/**
 * Swagger UI sur `/api/docs`, spec OpenAPI en JSON sur `/api/docs-json`.
 * Les schémas des corps et des paramètres viennent des DTO (plugin @nestjs/swagger).
 */
export function setupSwagger(app: INestApplication, name: string, description: string): void {
  const config = new DocumentBuilder()
    .setTitle(`Triply — ${name}`)
    .setDescription(
      `${description}\n\nErreurs au format \`application/problem+json\` ` +
        '`{ type, title, status, detail, code, retryable, correlationId }` (conventions.md). ' +
        'Obtenir un jeton : `POST /api/v1/auth/login` sur Identity, puis bouton **Authorize**.',
    )
    .setVersion('v1')
    .addBearerAuth()
    .addApiKey({ type: 'apiKey', in: 'header', name: 'X-Service-Token' }, SERVICE_TOKEN_SECURITY)
    .addSecurityRequirements('bearer')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document, {
    jsonDocumentUrl: 'api/docs-json',
    swaggerOptions: { persistAuthorization: true },
  });
}
