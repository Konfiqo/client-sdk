import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CountryProfile, Place } from '@konfiqo/client/commerce';
import { useAddressPlaces, useAddressProfile } from './use-address-lists';
import { apiError, deferred, mockClient, wrapper } from './test-utils';

const place = (name: string) => ({ code: name, name }) as Place;

describe('useAddressProfile', () => {
  it('gives the profile of the country, null for another one', async () => {
    const client = mockClient();
    const profile = { country: 'TR' } as CountryProfile;
    client.addresses.countries.mockResolvedValue([
      { country: 'TR', version: 'v1', profile },
    ]);
    const { result, rerender } = renderHook(
      ({ country }) => useAddressProfile(country),
      { wrapper: wrapper(client), initialProps: { country: 'TR' } },
    );
    expect(result.current).toEqual({ profile: null, isLoading: true });
    await waitFor(() => expect(result.current.profile).toBe(profile));
    rerender({ country: 'DE' });
    expect(result.current).toEqual({ profile: null, isLoading: false });
    expect(client.addresses.countries).toHaveBeenCalledTimes(1);
  });

  it('is null when the countries cannot be read', async () => {
    const client = mockClient();
    client.addresses.countries.mockRejectedValue(
      apiError('service_unavailable', 503, undefined),
    );
    const { result } = renderHook(() => useAddressProfile('TR'), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.profile).toBeNull();
  });
});

describe('useAddressPlaces', () => {
  it('reads the top level for null and nothing for undefined', async () => {
    const client = mockClient();
    client.addresses.children.mockResolvedValue([place('İstanbul')]);
    const { result, rerender } = renderHook(
      ({ parent }) => useAddressPlaces('TR', parent),
      {
        wrapper: wrapper(client),
        initialProps: { parent: undefined as string | null | undefined },
      },
    );
    expect(result.current).toEqual({
      places: [],
      isLoading: false,
      failed: false,
    });
    expect(client.addresses.children).not.toHaveBeenCalled();
    rerender({ parent: null });
    await waitFor(() => expect(result.current.places).toHaveLength(1));
    expect(client.addresses.children).toHaveBeenCalledWith('TR', null);
  });

  it('never shows the places of an earlier parent', async () => {
    const client = mockClient();
    const slow = deferred<Place[]>();
    client.addresses.children.mockImplementation((_c, parent) =>
      parent === 'a' ? slow.promise : Promise.resolve([place('of b')]),
    );
    const { result, rerender } = renderHook(
      ({ parent }) => useAddressPlaces('TR', parent),
      { wrapper: wrapper(client), initialProps: { parent: 'a' } },
    );
    rerender({ parent: 'b' });
    await waitFor(() => expect(result.current.places).toHaveLength(1));
    slow.resolve([place('of a')]);
    await slow.promise;
    expect(result.current.places.map((p) => p.name)).toEqual(['of b']);
  });

  it('says when the list cannot be read', async () => {
    const client = mockClient();
    client.addresses.children.mockRejectedValue(new Error('down'));
    const { result } = renderHook(() => useAddressPlaces('TR', null), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current).toEqual({
      places: [],
      isLoading: false,
      failed: true,
    });
  });
});
