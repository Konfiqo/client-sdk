// Only the parts of the Expo modules this package uses. The modules are
// peer dependencies; their own types apply in an app.

declare module 'expo-crypto' {
  export function getRandomBytes(byteCount: number): Uint8Array;
}

declare module 'expo-secure-store' {
  export function getItemAsync(key: string): Promise<string | null>;
  export function setItemAsync(key: string, value: string): Promise<void>;
  export function deleteItemAsync(key: string): Promise<void>;
}
