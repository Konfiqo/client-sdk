import { createSession, type Session } from '@konfiqo/client';
import { getItemAsync, setItemAsync } from 'expo-secure-store';
import {
  jwkThumbprint,
  nativeDpopSigner,
  type NativeDpopSigner,
} from './signer';
import { DEFAULT_PREFIX, secureTokenStore } from './token-store';

/** Options of {@link createNativeSession}. */
export interface NativeSessionOptions {
  /** The identity issuer origin, `https://id.acme.example` (no path). */
  issuer: string;
  /** The native client id the tokens are issued to. */
  clientId: string;
  /** A `fetch` implementation; defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Key prefix in the secure store (default `konfiqo.session`). */
  prefix?: string;
}

function b64urlEncode(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function loadOrCreateSigner(keyName: string): Promise<NativeDpopSigner> {
  let stored: string | null = null;
  try {
    stored = await getItemAsync(keyName);
  } catch {
    // An unreadable entry (e.g. a Keystore entry lost in a backup restore)
    // is treated like a missing key.
  }
  if (stored !== null) {
    try {
      return nativeDpopSigner({ secretKey: b64urlDecode(stored) });
    } catch {
      // Unreadable or invalid: treated like a missing key. The tokens bound
      // to the old key then fail the thumbprint check and are cleared.
    }
  }
  const signer = nativeDpopSigner();
  await setItemAsync(keyName, b64urlEncode(signer.secretKey));
  return signer;
}

// In-flight key loads by storage name, so two sessions created before the key
// exists share one key instead of racing to store two.
const pending = new Map<string, Promise<NativeDpopSigner>>();

function signerFor(keyName: string): Promise<NativeDpopSigner> {
  const inFlight = pending.get(keyName);
  if (inFlight) return inFlight;
  const promise = loadOrCreateSigner(keyName).finally(() => {
    pending.delete(keyName);
  });
  pending.set(keyName, promise);
  return promise;
}

/**
 * A persistent {@link Session} for an app: the DPoP key and the tokens live
 * in `expo-secure-store`. The key is created on first use and kept; tokens
 * bound to any other key read as signed out.
 */
export async function createNativeSession(
  options: NativeSessionOptions,
): Promise<Session> {
  const prefix = options.prefix ?? DEFAULT_PREFIX;
  const signer = await signerFor(`${prefix}.dpop`);
  const tokenStore = secureTokenStore({
    jkt: jwkThumbprint(await signer.publicJwk()),
    prefix,
  });
  return createSession({
    issuer: options.issuer,
    clientId: options.clientId,
    tokenStore,
    dpop: signer,
    fetch: options.fetch,
  });
}
