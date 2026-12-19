// Test helpers (not exported by any entry).
import { createHash } from 'node:crypto';

/** The decoded parts of a compact JWS. */
export function decodeJws(jws: string): {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signingInput: string;
  signature: Uint8Array<ArrayBuffer>;
} {
  const [h, p, s] = jws.split('.');
  const json = (part: string) =>
    JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
  return {
    header: json(h!),
    payload: json(p!),
    signingInput: `${h}.${p}`,
    signature: new Uint8Array(
      Buffer.from(s!, 'base64url'),
    ) as Uint8Array<ArrayBuffer>,
  };
}

/** Whether `jws` verifies with the ES256 public key in its own `jwk` header. */
export async function verifiesWithOwnJwk(jws: string): Promise<boolean> {
  const { header, signingInput, signature } = decodeJws(jws);
  const key = await crypto.subtle.importKey(
    'jwk',
    header.jwk as JsonWebKey,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
  return crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    signature,
    new TextEncoder().encode(signingInput),
  );
}

export function sha256b64url(value: string): string {
  return createHash('sha256').update(value).digest('base64url');
}

/** One recorded call of {@link mockFetch}. */
export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
  /** The request's `cache` mode, when one was set. */
  cache?: RequestCache;
}

/** A `fetch` that records calls and answers with `handler`. */
export function mockFetch(
  handler: (call: Call) => Response | Promise<Response>,
): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: { ...(init?.headers as Record<string, string>) },
      body: typeof init?.body === 'string' ? init.body : undefined,
    };
    if (init?.cache !== undefined) call.cache = init.cache;
    calls.push(call);
    return handler(call);
  };
  return { fetch: fn as typeof fetch, calls };
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
