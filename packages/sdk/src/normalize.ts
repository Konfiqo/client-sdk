import type {
  AppliedCampaign,
  Cart,
  CartLine,
  CouponReason,
  Order,
  PendingCampaign,
} from './models';

/**
 * Defensive readers for the discount fields. An API older than the
 * campaigns feature omits them: money reads as 0, lists as `[]`, the code
 * and its reason as null. Internal.
 */

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

const REASONS: ReadonlySet<string> = new Set<CouponReason>([
  'expired',
  'not_started',
  'min_subtotal',
  'first_order_only',
  'used_up',
  'not_combinable_better',
  'unknown',
]);

export function normalizeReason(v: unknown): CouponReason | null {
  return typeof v === 'string' && REASONS.has(v) ? (v as CouponReason) : null;
}

export function normalizeCampaigns(v: unknown): AppliedCampaign[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isObject).map((c) => ({
    ...(typeof c.campaignId === 'string' && { campaignId: c.campaignId }),
    buyerLabel: text(c.buyerLabel),
    discountMinor: num(c.discountMinor),
    shippingDiscountMinor: num(c.shippingDiscountMinor),
  }));
}

export function normalizePending(v: unknown): PendingCampaign[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isObject).map((c) => ({
    ...(typeof c.campaignId === 'string' && { campaignId: c.campaignId }),
    buyerLabel: text(c.buyerLabel),
  }));
}

export function normalizeCartLine(l: Record<string, unknown>): CartLine {
  return { ...l, discountMinor: num(l.discountMinor) } as unknown as CartLine;
}

export function normalizeCart(c: Cart): Cart {
  const r = c as unknown as Record<string, unknown>;
  return {
    ...c,
    lines: (Array.isArray(r.lines) ? r.lines : []).map((l) =>
      normalizeCartLine(l as Record<string, unknown>),
    ),
    discountMinor: num(r.discountMinor),
    shippingDiscountMinor: num(r.shippingDiscountMinor),
    appliedCampaigns: normalizeCampaigns(r.appliedCampaigns),
    pendingCampaigns: normalizePending(r.pendingCampaigns),
    couponCode: typeof r.couponCode === 'string' ? r.couponCode : null,
    codeReason: normalizeReason(r.codeReason),
  };
}

export function normalizeOrder(o: Order): Order {
  const r = o as unknown as Record<string, unknown>;
  return {
    ...o,
    discountMinor: num(r.discountMinor),
    shippingDiscountMinor: num(r.shippingDiscountMinor),
    appliedCampaigns: normalizeCampaigns(r.appliedCampaigns),
    lines: (Array.isArray(r.lines) ? r.lines : []).map((l) => ({
      ...(l as object),
      discountMinor: num((l as Record<string, unknown>).discountMinor),
    })) as Order['lines'],
  };
}
