// @vitest-environment node
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const entry = fileURLToPath(new URL('./index.ts', import.meta.url));
// The client from source: the test runs before any build.
const client = fileURLToPath(
  new URL('../../client/src/index.ts', import.meta.url),
);

async function bundle(): Promise<string> {
  const out = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    globalName: 'KonfiqoWeb',
    target: 'es2022',
    logLevel: 'silent',
    alias: { '@konfiqo/client': client },
  });
  return out.outputFiles[0]!.text;
}

type Web = typeof import('./index');

describe('bundles', () => {
  it('runs as a browser bundle (no Node builtins) and mounts a payment', async () => {
    const code = await bundle();
    expect(code).not.toMatch(/\brequire\(/);
    const dom = new JSDOM('<!doctype html><div id="pay"></div>', {
      runScripts: 'dangerously',
    });
    const script = dom.window.document.createElement('script');
    script.textContent = code;
    dom.window.document.body.appendChild(script);
    const web = (dom.window as unknown as { KonfiqoWeb: Web }).KonfiqoWeb;
    const el = dom.window.document.getElementById(
      'pay',
    ) as unknown as HTMLElement;
    expect(
      web.mountPayment(el, { presentation: 'closed', page: 'paid' }).kind,
    ).toBe('closed');
  });
});
