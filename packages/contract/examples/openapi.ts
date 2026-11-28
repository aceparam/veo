// examples/openapi.ts
// The OpenAPI document as text, exactly as it is committed in openapi/v1.json.
import { buildOpenApiDocument, serializeOpenApiDocument } from '@app/contract/openapi';

export const publishedDocument = serializeOpenApiDocument(buildOpenApiDocument());
