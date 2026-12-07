import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { OrderReturn } from '@konfiqo/client/commerce';
import { useReturnActions } from './use-return-actions';
import { apiError, deferred, mockClient, wrapper } from './test-utils';

const input = {
  lines: [{ lineId: 'l1', quantity: 1, reason: 'defective' as const }],
  note: 'Cracked',
};

const orderReturn = (patch: Partial<OrderReturn> = {}): OrderReturn => ({
  id: 'r1',
  returnNumber: 'ORD-1-R1',
  status: 'requested',
  lines: [{ lineId: 'l1', quantity: 1, reason: 'defective' }],
  carrier: null,
  returnCode: null,
  instructions: null,
  requestedAt: '2026-11-20T10:00:00.000Z',
  refundAmountMinor: 0,
  rejectionReason: null,
  ...patch,
});

describe('useReturnActions', () => {
  it('starts idle', () => {
    const client = mockClient();
    const { result } = renderHook(() => useReturnActions('o1', 'tok'), {
      wrapper: wrapper(client),
    });
    expect(result.current.pending).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('create calls the client and onDone after success', async () => {
    const client = mockClient();
    client.orders.createReturn.mockResolvedValue(orderReturn());
    const onDone = vi.fn();
    const { result } = renderHook(
      () => useReturnActions('o1', 'tok', { onDone }),
      { wrapper: wrapper(client) },
    );
    let created: OrderReturn | undefined;
    await act(async () => {
      created = await result.current.create(input);
    });
    expect(client.orders.createReturn).toHaveBeenCalledWith('o1', 'tok', input);
    expect(created?.id).toBe('r1');
    expect(onDone).toHaveBeenCalledOnce();
    expect(result.current.pending).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('cancel calls the client and onDone after success', async () => {
    const client = mockClient();
    client.orders.cancelReturn.mockResolvedValue(
      orderReturn({ status: 'cancelled' }),
    );
    const onDone = vi.fn();
    const { result } = renderHook(
      () => useReturnActions('o1', 'tok', { onDone }),
      { wrapper: wrapper(client) },
    );
    await act(async () => {
      await result.current.cancel('r1');
    });
    expect(client.orders.cancelReturn).toHaveBeenCalledWith('o1', 'r1', 'tok');
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('error is exposed, rejects, and onDone is not called', async () => {
    const client = mockClient();
    const failure = apiError('return_not_allowed', 409, {
      reason: 'window_closed',
    });
    client.orders.createReturn.mockRejectedValue(failure);
    const onDone = vi.fn();
    const { result } = renderHook(
      () => useReturnActions('o1', 'tok', { onDone }),
      { wrapper: wrapper(client) },
    );
    await act(async () => {
      await expect(result.current.create(input)).rejects.toBe(failure);
    });
    expect(result.current.error).toBe(failure);
    expect(result.current.pending).toBe(false);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('clears the error when the next call starts', async () => {
    const client = mockClient();
    client.orders.createReturn.mockRejectedValueOnce(
      apiError('invalid_return', 400, undefined),
    );
    client.orders.createReturn.mockResolvedValueOnce(orderReturn());
    const { result } = renderHook(() => useReturnActions('o1', 'tok'), {
      wrapper: wrapper(client),
    });
    await act(async () => {
      await result.current.create(input).catch(() => undefined);
    });
    expect(result.current.error?.code).toBe('invalid_return');
    await act(async () => {
      await result.current.create(input);
    });
    expect(result.current.error).toBeNull();
  });

  it('is pending while a call is in flight and a second call shares it', async () => {
    const client = mockClient();
    const d = deferred<OrderReturn>();
    client.orders.createReturn.mockReturnValue(d.promise);
    const { result } = renderHook(() => useReturnActions('o1', 'tok'), {
      wrapper: wrapper(client),
    });
    let first!: Promise<OrderReturn>;
    let second!: Promise<OrderReturn>;
    act(() => {
      first = result.current.create(input);
      second = result.current.create(input);
    });
    expect(result.current.pending).toBe(true);
    expect(second).toBe(first);
    expect(client.orders.createReturn).toHaveBeenCalledOnce();
    await act(async () => {
      d.resolve(orderReturn());
      await first;
    });
    await waitFor(() => expect(result.current.pending).toBe(false));
  });

  it('wraps a non-storefront failure so error is always a StorefrontError', async () => {
    const client = mockClient();
    client.orders.cancelReturn.mockRejectedValue(new Error('not mocked'));
    const { result } = renderHook(() => useReturnActions('o1', 'tok'), {
      wrapper: wrapper(client),
    });
    await act(async () => {
      await result.current.cancel('r1').catch(() => undefined);
    });
    expect(result.current.error?.code).toBe('network_error');
  });
});
