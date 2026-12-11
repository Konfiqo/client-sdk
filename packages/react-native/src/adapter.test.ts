import { IdentityError } from '@konfiqo/client';
import { describe, expect, it, vi } from 'vitest';
import { nativeSessionAdapter } from './adapter';

function setup(opts: {
  signedIn?: boolean;
  userinfo?: () => Promise<unknown>;
}) {
  const identity = {
    userinfo: vi.fn(
      opts.userinfo ?? (async () => ({ sub: 'u-1', cid: 'c-1' })),
    ),
    signOut: vi.fn(async () => {}),
  };
  const session = { signedIn: vi.fn(async () => opts.signedIn ?? true) };
  return {
    identity,
    adapter: nativeSessionAdapter(identity as never, session),
  };
}

describe('nativeSessionAdapter', () => {
  it('null when signed out', async () => {
    const { adapter, identity } = setup({ signedIn: false });
    expect(await adapter.whoami()).toBeNull();
    expect(identity.userinfo).not.toHaveBeenCalled();
  });

  it('{sub, cid} from userinfo', async () => {
    const { adapter } = setup({
      userinfo: async () => ({ sub: 'u-1', cid: 'c-1', email: 'a@b.c' }),
    });
    expect(await adapter.whoami()).toEqual({ sub: 'u-1', cid: 'c-1' });
  });

  it.each(['session_expired', 'not_signed_in'] as const)(
    'null on %s',
    async (code) => {
      const { adapter } = setup({
        userinfo: async () => {
          throw new IdentityError(code, 0, code);
        },
      });
      expect(await adapter.whoami()).toBeNull();
    },
  );

  it('null on a 401', async () => {
    const { adapter } = setup({
      userinfo: async () => {
        throw new IdentityError('invalid_token', 401, 'nope');
      },
    });
    expect(await adapter.whoami()).toBeNull();
  });

  it('throws on network_error', async () => {
    const { adapter } = setup({
      userinfo: async () => {
        throw new IdentityError('network_error', 0, 'offline');
      },
    });
    await expect(adapter.whoami()).rejects.toMatchObject({
      code: 'network_error',
    });
  });

  it('throws on an error that is not an IdentityError', async () => {
    const { adapter } = setup({
      userinfo: async () => {
        throw new Error('boom');
      },
    });
    await expect(adapter.whoami()).rejects.toThrow('boom');
  });

  it('throws when userinfo has no cid', async () => {
    const { adapter } = setup({ userinfo: async () => ({ sub: 'u-1' }) });
    await expect(adapter.whoami()).rejects.toMatchObject({
      code: 'invalid_response',
    });
  });

  it('signOut calls identity.signOut', async () => {
    const { adapter, identity } = setup({});
    await adapter.signOut();
    expect(identity.signOut).toHaveBeenCalledTimes(1);
  });
});
