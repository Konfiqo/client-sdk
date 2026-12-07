import { useCallback, useEffect, useRef, useState } from 'react';
import {
  StorefrontError,
  isStorefrontError,
  type CreateReturnInput,
  type OrderReturn,
} from '@konfiqo/client/commerce';
import { useStorefrontContext } from './provider';

/** Options of {@link useReturnActions}. */
export interface UseReturnActionsOptions {
  /**
   * Called after a return was opened or cancelled, e.g. to read the order
   * again (`refetch()` of `useOrder`).
   */
  onDone?: () => void;
}

/** What {@link useReturnActions} returns. */
export interface UseReturnActionsResult {
  /**
   * Opens a return (`orders.createReturn`). Resolves with the return, or
   * rejects with the error (also in `error`). A call while another action
   * is in flight returns that action's promise, so a double click sends one
   * request.
   */
  create(input: CreateReturnInput): Promise<OrderReturn>;
  /** Cancels a `requested` or `approved` return (`orders.cancelReturn`). */
  cancel(returnId: string): Promise<OrderReturn>;
  /** An action is in flight. */
  pending: boolean;
  /**
   * The last action's error, or null. Cleared when the next action starts.
   * Switch on `error.code`: `return_not_allowed` carries `details.reason`.
   */
  error: StorefrontError | null;
}

const asStorefrontError = (e: unknown): StorefrontError =>
  isStorefrontError(e)
    ? e
    : new StorefrontError(
        'network_error',
        0,
        e instanceof Error ? e.message : 'Return request failed',
        undefined,
        { cause: e },
      );

/**
 * Opens and cancels returns of one order for the buyer holding its token
 * (the same `orderId` and `token` as `useOrder`). Like `useOrder`, it never
 * logs the token or puts it anywhere but the request.
 */
export function useReturnActions(
  orderId: string,
  token: string,
  opts: UseReturnActionsOptions = {},
): UseReturnActionsResult {
  const { client } = useStorefrontContext();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<StorefrontError | null>(null);
  const inFlight = useRef<Promise<OrderReturn> | null>(null);
  const alive = useRef(true);
  const onDone = useRef(opts.onDone);
  onDone.current = opts.onDone;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const run = useCallback((action: () => Promise<OrderReturn>) => {
    if (inFlight.current) return inFlight.current;
    setPending(true);
    setError(null);
    const p = action().then(
      (result) => {
        inFlight.current = null;
        if (alive.current) setPending(false);
        onDone.current?.();
        return result;
      },
      (e: unknown) => {
        inFlight.current = null;
        const err = asStorefrontError(e);
        if (alive.current) {
          setPending(false);
          setError(err);
        }
        throw err;
      },
    );
    inFlight.current = p;
    return p;
  }, []);

  const create = useCallback(
    (input: CreateReturnInput) =>
      run(() => client.orders.createReturn(orderId, token, input)),
    [client, orderId, token, run],
  );
  const cancel = useCallback(
    (returnId: string) =>
      run(() => client.orders.cancelReturn(orderId, returnId, token)),
    [client, orderId, token, run],
  );

  return { create, cancel, pending, error };
}
