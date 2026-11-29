import { z } from 'zod';

/**
 * An identifier issued by the API.
 *
 * Identifiers are opaque: the contract types them as plain strings and never
 * documents a format, so the server can change how it creates them without
 * breaking an app version that is already installed. Do not add a format,
 * pattern or length to this schema.
 */
export const opaqueIdSchema = z.string().meta({
  description:
    'Opaque identifier. Store it and send it back unchanged; its internal form can change.',
});

/** A pagination cursor issued by the API. Opaque in the same way as an identifier. */
export const cursorSchema = z.string().meta({
  description:
    'Opaque pagination cursor. Store it and send it back unchanged; its internal form can change.',
});
