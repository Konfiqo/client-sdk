/**
 * The base of every error a Konfiqo client throws. Each API area extends it
 * with its own codes (for example `StorefrontError` in
 * `@konfiqo/client/commerce`), so `e instanceof KonfiqoError` tells a client
 * failure from any other error.
 */
export class KonfiqoError extends Error {
  /**
   * @param message - a human-readable description (not for display logic)
   * @param options - `cause`: the underlying error, if any
   */
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'KonfiqoError';
  }
}
