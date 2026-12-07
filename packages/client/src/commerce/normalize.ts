import type {
  AgreementsQuote,
  AppliedCampaign,
  Cart,
  CartAgreements,
  CartInvoice,
  CartLine,
  CouponReason,
  GiftCardReason,
  GiftCardShare,
  Order,
  PendingCampaign,
  Store,
  StoreIdentity,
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
  'min_quantity',
  'used_up',
  'not_combinable_better',
  'unknown',
]);

export function normalizeReason(v: unknown): CouponReason | null {
  return typeof v === 'string' && REASONS.has(v) ? (v as CouponReason) : null;
}

const GIFT_CARD_REASONS: ReadonlySet<string> = new Set<GiftCardReason>([
  'unknown',
  'expired',
  'empty',
  'inactive',
  'too_many',
]);

export function normalizeGiftCardReason(v: unknown): GiftCardReason | null {
  return typeof v === 'string' && GIFT_CARD_REASONS.has(v)
    ? (v as GiftCardReason)
    : null;
}

/**
 * The cards of a `giftCards` array (entries that are not a card are
 * dropped); an API without it has at most one card, read from
 * `giftCardLast4` and `giftCardMinor` with an empty id.
 */
function normalizeGiftCards(r: Record<string, unknown>): GiftCardShare[] {
  if (Array.isArray(r.giftCards)) {
    return r.giftCards.flatMap((c) => {
      if (
        !isObject(c) ||
        typeof c.id !== 'string' ||
        typeof c.last4 !== 'string'
      ) {
        return [];
      }
      return [{ id: c.id, last4: c.last4, amountMinor: num(c.amountMinor) }];
    });
  }
  return typeof r.giftCardLast4 === 'string' && r.giftCardLast4 !== ''
    ? [{ id: '', last4: r.giftCardLast4, amountMinor: num(r.giftCardMinor) }]
    : [];
}

/** The gift card share of a total: absent fields read as no card. */
export function normalizeGiftCard(
  r: Record<string, unknown>,
  totalMinor: number,
): {
  giftCardMinor: number;
  amountDueMinor: number;
  giftCardLast4: string | null;
  giftCards: GiftCardShare[];
} {
  return {
    giftCardMinor: num(r.giftCardMinor),
    amountDueMinor:
      typeof r.amountDueMinor === 'number' ? r.amountDueMinor : totalMinor,
    giftCardLast4: typeof r.giftCardLast4 === 'string' ? r.giftCardLast4 : null,
    giftCards: normalizeGiftCards(r),
  };
}

/** The last four characters of every card an order was paid with. */
export function normalizeGiftCardLast4s(r: Record<string, unknown>): string[] {
  if (Array.isArray(r.giftCardLast4s)) {
    return r.giftCardLast4s.filter((v): v is string => typeof v === 'string');
  }
  return typeof r.giftCardLast4 === 'string' && r.giftCardLast4 !== ''
    ? [r.giftCardLast4]
    : [];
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
  return {
    ...l,
    discountMinor: num(l.discountMinor),
    taxMinor: num(l.taxMinor),
  } as unknown as CartLine;
}

/** No `invoice` (older API, or a person invoice): `{ kind: 'person' }`. */
function normalizeInvoice(v: unknown): CartInvoice {
  if (isObject(v) && v.kind === 'company') {
    return {
      kind: 'company',
      title: text(v.title),
      taxNumberLast4: text(v.taxNumberLast4),
      taxOffice: text(v.taxOffice),
    };
  }
  return { kind: 'person' };
}

export function normalizeCart(c: Cart): Cart {
  const r = c as unknown as Record<string, unknown>;
  return {
    ...c,
    ...(isObject(r.customer) && {
      customer: {
        ...r.customer,
        invoice: normalizeInvoice(r.customer.invoice),
      } as unknown as Cart['customer'],
    }),
    taxMinor: num(r.taxMinor),
    pricesIncludeTax: r.pricesIncludeTax !== false,
    lines: (Array.isArray(r.lines) ? r.lines : []).map((l) =>
      normalizeCartLine(l as Record<string, unknown>),
    ),
    discountMinor: num(r.discountMinor),
    shippingDiscountMinor: num(r.shippingDiscountMinor),
    appliedCampaigns: normalizeCampaigns(r.appliedCampaigns),
    pendingCampaigns: normalizePending(r.pendingCampaigns),
    couponCode: typeof r.couponCode === 'string' ? r.couponCode : null,
    codeReason: normalizeReason(r.codeReason),
    ...normalizeGiftCard(r, num(r.totalMinor)),
  };
}

export function normalizeOrder(o: Order): Order {
  const r = o as unknown as Record<string, unknown>;
  return {
    ...o,
    discountMinor: num(r.discountMinor),
    shippingDiscountMinor: num(r.shippingDiscountMinor),
    taxMinor: num(r.taxMinor),
    pricesIncludeTax: r.pricesIncludeTax !== false,
    appliedCampaigns: normalizeCampaigns(r.appliedCampaigns),
    ...normalizeGiftCard(r, num(r.totalMinor)),
    giftCardLast4s: normalizeGiftCardLast4s(r),
    lines: (Array.isArray(r.lines) ? r.lines : []).map((l) => ({
      ...(l as object),
      discountMinor: num((l as Record<string, unknown>).discountMinor),
    })) as Order['lines'],
  };
}

export function normalizeAgreements(a: CartAgreements): CartAgreements {
  const q = (a as unknown as Record<string, unknown>).quote;
  const quote: AgreementsQuote | null = isObject(q)
    ? {
        subtotalMinor: num(q.subtotalMinor),
        discountMinor: num(q.discountMinor),
        shippingMinor: num(q.shippingMinor),
        shippingDiscountMinor: num(q.shippingDiscountMinor),
        taxMinor: num(q.taxMinor),
        pricesIncludeTax: q.pricesIncludeTax !== false,
        totalMinor: num(q.totalMinor),
        appliedCampaigns: normalizeCampaigns(q.appliedCampaigns),
        pendingCampaigns: normalizePending(q.pendingCampaigns),
        codeReason: normalizeReason(q.codeReason),
        ...normalizeGiftCard(q, num(q.totalMinor)),
        giftCardReason: normalizeGiftCardReason(q.giftCardReason),
      }
    : null;
  return { ...a, quote };
}

/**
 * The issuer as an https origin: commerce serves a bare host
 * (`id.acme.example`), which becomes `https://id.acme.example`; an https
 * origin stays; anything else (http, a path, an invalid host) is null.
 */
function issuerOriginOf(v: string): string | null {
  const raw = v.trim();
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)
    ? raw
    : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (
    url.protocol !== 'https:' ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== '' ||
    url.username !== '' ||
    url.password !== '' ||
    candidate.endsWith('/') !== /\/$/.test(raw) ||
    raw.includes('?') ||
    raw.includes('#')
  ) {
    return null;
  }
  return url.origin;
}

/** `Store.identity` as served, or null (absent, or not the expected shape). */
function identityOf(v: unknown): StoreIdentity | null {
  const i = v as Partial<StoreIdentity> | null | undefined;
  if (!i || typeof i.issuer !== 'string' || typeof i.clientId !== 'string') {
    return null;
  }
  const issuer = issuerOriginOf(i.issuer);
  return issuer && i.clientId ? { issuer, clientId: i.clientId } : null;
}

/**
 * Flags absent on older APIs: `hasCodeCampaigns` true (the code field
 * stays), `companyInvoice` false (no Kurumsal choice), `pricesIncludeTax`
 * true (no "+ KDV"), `hasGiftCards` false (no gift card field),
 * `identity` null (no sign-in).
 */
export function normalizeStore(s: Store): Store {
  const r = s as unknown as Record<string, unknown>;
  return {
    ...s,
    hasCodeCampaigns: r.hasCodeCampaigns !== false,
    companyInvoice: r.companyInvoice === true,
    pricesIncludeTax: r.pricesIncludeTax !== false,
    hasGiftCards: r.hasGiftCards === true,
    identity: identityOf(r.identity),
  };
}
