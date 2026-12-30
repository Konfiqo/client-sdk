import type { CountryProfile, Place } from '@konfiqo/client/commerce';
import { useStorefrontContext } from './provider';
import { useResource } from './use-resource';

const NONE: Place[] = [];

/**
 * How addresses of a country are asked for (`client.addresses`). `profile` is
 * null for a country without a list, and when the lists cannot be read: take
 * typed names then.
 */
export function useAddressProfile(country: string): {
  profile: CountryProfile | null;
  isLoading: boolean;
} {
  const { client } = useStorefrontContext();
  const { data, isLoading } = useResource('address-countries', client, () =>
    client.addresses.countries(),
  );
  return {
    profile: data?.find((c) => c.country === country)?.profile ?? null,
    isLoading,
  };
}

/**
 * The places right under `parent`: null for the top level, undefined while
 * there is no parent yet (nothing is read). `failed`: the list cannot be read.
 */
export function useAddressPlaces(
  country: string,
  parent: string | null | undefined,
): { places: Place[]; isLoading: boolean; failed: boolean } {
  const { client } = useStorefrontContext();
  const { data, error, isLoading } = useResource(
    parent === undefined ? null : `address-places:${country}:${parent ?? ''}`,
    client,
    () => client.addresses.children(country, parent ?? null),
  );
  return { places: data ?? NONE, isLoading, failed: error !== null };
}
