import type { AddressSource } from './address-lists';

type Ask = <T>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
) => Promise<T>;

const query = (values: Record<string, string | number | null | undefined>) =>
  new URLSearchParams(
    Object.entries(values).flatMap(([key, value]) =>
      value === undefined || value === null ? [] : [[key, String(value)]],
    ),
  ).toString();

/** The address lists of the store, as the address forms ask for them. */
export function addressSource(ask: Ask): AddressSource {
  const base = '/v1/address-areas';
  return {
    countries: async () =>
      (
        await ask<{
          countries: Awaited<ReturnType<AddressSource['countries']>>;
        }>('GET', `${base}/countries`)
      ).countries,
    children: async (country, parent) =>
      (
        await ask<{ places: Awaited<ReturnType<AddressSource['children']>> }>(
          'GET',
          `${base}?${query({ country, parent })}`,
        )
      ).places,
    search: async (country, q, { level, within, limit } = {}) =>
      (
        await ask<{ matches: Awaited<ReturnType<AddressSource['search']>> }>(
          'GET',
          `${base}/search?${query({ country, q, level, within, limit })}`,
        )
      ).matches,
    check: (address) => ask('POST', `${base}/check`, address),
  };
}
