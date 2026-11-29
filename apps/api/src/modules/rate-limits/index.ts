/**
 * How much each limit allows within one hour. The service runs with
 * `defaultLimitSizes`; a test passes smaller numbers so that it reaches a
 * limit in a few requests.
 */
export interface LimitSizes {
  /**
   * Codes that may be requested for one email address, counted separately for
   * signing in and for deleting an account.
   */
  readonly codesPerAddress: number;
  /** Requests one network origin may make to each limited route. */
  readonly requestsPerNetworkOrigin: number;
  /** Wrong attempts after which a code stops working. */
  readonly wrongAttemptsPerCode: number;
}

export const defaultLimitSizes: LimitSizes = {
  codesPerAddress: 5,
  requestsPerNetworkOrigin: 20,
  wrongAttemptsPerCode: 5,
};

/**
 * Finds the network origin of a request: the client address as the host
 * reports it, or `null` when it cannot be determined. Requests with no known
 * origin are counted together in one shared bucket.
 *
 * It is passed in, not read from the socket, because the address a server
 * sees is its proxy's, and so that a test can choose it.
 */
export type NetworkOriginResolver = (request: Request) => string | null;

/** Knows no origin, so every request falls into the shared bucket. */
export const unknownNetworkOrigin: NetworkOriginResolver = () => null;
