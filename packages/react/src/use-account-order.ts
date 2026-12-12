import type { UseOrderOptions, UseOrderResult } from './use-order';
import { useOrderReader } from './use-order';
import { useStorefrontContext } from './provider';

/**
 * The signed-in buyer's own order (`account.order(number)`), by its number
 * (`order.number`, e.g. `261115-ABC`): no order token needed, so orders
 * placed on the web or another device open too. Same result and polling as
 * {@link useOrder} (`pollUntilFinal` reads again until the order is
 * settled). A `null` or empty number reads nothing. `error` is
 * `not_signed_in` without a session and `order_not_found` for a number that
 * is not the buyer's.
 */
export function useAccountOrder(
  number: string | null | undefined,
  options: UseOrderOptions = {},
): UseOrderResult {
  const { client } = useStorefrontContext();
  return useOrderReader(
    client,
    number ? number : null,
    (signal) => client.account.order(number!, { signal }),
    options.pollUntilFinal ?? false,
  );
}
