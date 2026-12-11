// Test doubles for `expo-crypto` and `expo-secure-store` (aliased in
// vitest.config.ts). Not part of the build.
import { randomBytes } from 'node:crypto';

export function getRandomBytes(byteCount: number): Uint8Array {
  return new Uint8Array(randomBytes(byteCount));
}

const store = new Map<string, string>();

export async function getItemAsync(key: string): Promise<string | null> {
  return store.get(key) ?? null;
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  store.set(key, value);
}

export async function deleteItemAsync(key: string): Promise<void> {
  store.delete(key);
}

/** Test helper: the whole in-memory secure store. */
export function secureStoreEntries(): Map<string, string> {
  return store;
}

/** Test helper: empties the in-memory secure store. */
export function resetSecureStore(): void {
  store.clear();
}
