// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { KonfiqoError } from '../errors';
import { type Call, json, mockFetch } from '../session/test-helpers';
import {
  BrandingError,
  createBrandingClient,
  isBrandingError,
  type Branding,
} from './index';

const CLIENT_ID = '0b7d3c2e-5f1a-4c8e-9d6b-2a1f3e4c5d6e';
const ORANGE: Branding = {
  name: 'Acme',
  logoUrl: 'https://files.example/logo.png',
  theme: { schemaVersion: 1, name: 'Orange', brand: { primary: '#f97316' } },
};

function setup(handler: (call: Call) => Response | Promise<Response>) {
  const { fetch, calls } = mockFetch(handler);
  const client = createBrandingClient({ clientId: CLIENT_ID, fetch });
  return { client, calls };
}

describe('createBrandingClient', () => {
  it('reads the branding with the client id and no other header of a caller', async () => {
    const { client, calls } = setup(() => json(ORANGE));
    expect(await client.read()).toEqual(ORANGE);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://gateway.konfiqo.com/v1/branding');
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.headers['x-konfiqo-client']).toBe(CLIENT_ID);
    expect(calls[0]!.headers).not.toHaveProperty('authorization');
  });

  it('uses another gateway without its closing slash', async () => {
    const { fetch, calls } = mockFetch(() => json(ORANGE));
    const client = createBrandingClient({
      clientId: CLIENT_ID,
      baseUrl: 'https://gateway.test/',
      fetch,
    });
    await client.read();
    expect(client.baseUrl).toBe('https://gateway.test');
    expect(client.clientId).toBe(CLIENT_ID);
    expect(calls[0]!.url).toBe('https://gateway.test/v1/branding');
  });

  it('tells no theme chosen (null) from a theme that is not known', async () => {
    const none = setup(() => json({ name: null, logoUrl: null, theme: null }));
    expect(await none.client.read()).toEqual({
      name: null,
      logoUrl: null,
      theme: null,
    });
    const unknown = setup(() => json({ name: 'Acme', logoUrl: null }));
    expect(await unknown.client.read()).toEqual({
      name: 'Acme',
      logoUrl: null,
    });
  });

  it.each([
    ['a text', '"orange"'],
    ['a list', '[]'],
    ['a theme that is not an object', '{"name":"A","theme":"orange"}'],
    ['a theme that is a list', '{"name":"A","theme":[]}'],
  ])('refuses %s as invalid_response', async (_what, body) => {
    const { client } = setup(
      () =>
        new Response(body, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    await expect(client.read()).rejects.toMatchObject({
      key: 'invalid_response',
      status: 200,
      code: 210105002,
    });
  });

  it("rejects with the gateway's code", async () => {
    const { client } = setup(() =>
      json({ error: { code: 110305001, key: 'upstream_unavailable' } }, 503),
    );
    const e = await client.read().catch((x: unknown) => x);
    expect(isBrandingError(e)).toBe(true);
    expect(e).toBeInstanceOf(BrandingError);
    expect(e).toBeInstanceOf(KonfiqoError);
    expect(e).toMatchObject({
      code: 110305001,
      key: 'upstream_unavailable',
      status: 503,
    });
  });

  it('rejects with network_error, and with aborted', async () => {
    const down = setup(() => {
      throw new TypeError('fetch failed');
    });
    await expect(down.client.read()).rejects.toMatchObject({
      key: 'network_error',
      status: 0,
      code: 210105001,
    });
    const { client } = setup(() => json(ORANGE));
    await expect(
      client.read({ signal: AbortSignal.abort() }),
    ).rejects.toMatchObject({ key: 'aborted' });
  });

  it.each(['', 'app', CLIENT_ID.replaceAll('-', '')])(
    'throws for a client id that is not a UUID (%s)',
    (clientId) => {
      expect(() => createBrandingClient({ clientId })).toThrow(TypeError);
    },
  );
});
