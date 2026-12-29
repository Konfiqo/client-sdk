import { describe, expect, it, vi } from 'vitest';
import { createStorefrontClient, type Address } from './index';

const PLACE = {
  code: 'TR-34',
  level: 1,
  type: 'province',
  parentCode: null,
  name: 'İstanbul',
  town: null,
  postalCodes: [],
};

function setup(status: number, body: unknown) {
  const fetch = vi.fn(
    async (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
  );
  const client = createStorefrontClient({
    baseUrl: 'https://api.example.test',
    publishableKey: 'pk_live_abc',
    fetch,
  });
  const asked = () =>
    fetch.mock.calls.map(([url, init]) => [
      init?.method ?? 'GET',
      String(url).replace('https://api.example.test', ''),
    ]);
  return { client, fetch, asked };
}

describe('client.addresses', () => {
  it('reads countries and places with the publishable key', async () => {
    const countries = [{ country: 'TR', version: 'v1', profile: {} }];
    const first = setup(200, { countries });
    expect(await first.client.addresses.countries()).toEqual(countries);
    const { client, fetch, asked } = setup(200, { places: [PLACE] });
    expect(await client.addresses.children('TR', null)).toEqual([PLACE]);
    await client.addresses.children('TR', 'TR-34');
    expect(first.asked()).toEqual([['GET', '/v1/address-areas/countries']]);
    expect(asked()).toEqual([
      ['GET', '/v1/address-areas?country=TR'],
      ['GET', '/v1/address-areas?country=TR&parent=TR-34'],
    ]);
    expect(
      new Headers(fetch.mock.calls[0]![1]?.headers).get(
        'x-konfiqo-publishable-key',
      ),
    ).toBe('pk_live_abc');
  });

  it('searches with encoded text and only the options given', async () => {
    const matches = [{ place: PLACE, path: [PLACE] }];
    const { client, asked } = setup(200, { matches });
    expect(await client.addresses.search('TR', 'şişli')).toEqual(matches);
    await client.addresses.search('TR', 'a&b', {
      level: 3,
      within: 'TR-34',
      limit: 5,
    });
    expect(asked()).toEqual([
      ['GET', '/v1/address-areas/search?country=TR&q=%C5%9Fi%C5%9Fli'],
      [
        'GET',
        '/v1/address-areas/search?country=TR&q=a%26b&level=3&within=TR-34&limit=5',
      ],
    ]);
  });

  it('posts the address to check', async () => {
    const address = { country: 'TR', city: 'A', district: 'B', line1: 'C' };
    const { client, fetch, asked } = setup(200, { ok: true, address });
    expect(await client.addresses.check(address)).toEqual({
      ok: true,
      address,
    });
    expect(asked()).toEqual([['POST', '/v1/address-areas/check']]);
    expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body))).toEqual(address);
  });

  it('rejects on a commerce without the lists', async () => {
    const { client } = setup(404, { message: 'Cannot GET' });
    await expect(client.addresses.countries()).rejects.toMatchObject({
      status: 404,
    });
  });

  it('is one object, as a list keeps its answers by it', () => {
    const { client } = setup(200, {});
    expect(client.addresses).toBe(client.addresses);
  });

  it('an address takes the neighbourhood and the codes', () => {
    const address: Address = {
      country: 'TR',
      city: 'İstanbul',
      district: 'Kadıköy',
      neighborhood: 'Caferağa',
      provinceCode: 'TR-34',
      districtCode: '11',
      neighborhoodCode: '22',
      line1: 'Moda Cad. 5',
    };
    expect(address.neighborhood).toBe('Caferağa');
  });
});
