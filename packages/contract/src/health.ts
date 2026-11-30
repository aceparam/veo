import { z } from 'zod';

/** `GET /v1/health`: the service is running. */
export const healthResponseSchema = z.object({ status: z.literal('ok') });
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/**
 * `GET /v1/health/ready`: the service can reach its database. When it cannot,
 * the API answers 503 with an error response whose code is `not_ready`.
 *
 * `lastPurgeAt` is when the service last deleted, on its own schedule, what
 * had been kept as long as it may be. It is absent until that has succeeded
 * once since the service started. It is there for whoever watches the
 * service from outside; no app reads it, and the service is ready or not
 * whatever it says.
 */
export const readinessResponseSchema = z.object({
  status: z.literal('ready'),
  lastPurgeAt: z.string().optional().meta({
    description:
      'When the scheduled purge of expired records last succeeded, as ISO 8601 in UTC, for example 2026-12-01T09:30:00.000Z. Absent until it has succeeded once since the service started.',
  }),
});
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;
