import type { SessionTokenStore } from './sessionTokenStore';

/**
 * The web build's token store, which stores nothing.
 *
 * A browser carries the session in a cookie that page scripts cannot read,
 * the API never sends a token to a browser, and the API client never asks
 * for one on web. This file exists so the web bundle does not include the
 * Android and iOS storage module.
 */
export const sessionTokenStore: SessionTokenStore = {
  read: () => Promise.resolve(null),
  write: () => Promise.resolve(),
  remove: () => Promise.resolve(),
};
