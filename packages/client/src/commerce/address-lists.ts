// The same types as `@konfiqo/utils/address`, written out here because this
// package has no dependencies; address-lists.test.ts keeps the two alike.

/** How deep a place is in its country's list: 1 is the top. */
export type AreaLevel = 1 | 2 | 3;
/** The address field that holds the name of a level's place. */
export type AreaField = 'city' | 'district' | 'neighborhood';
/** One place of a country's list. */
export interface Place {
  /** Given once and never reused. */
  code: string;
  level: AreaLevel;
  /** What the country calls it; for Turkey `province`, `district`, `mahalle` or `koy`. */
  type: string;
  parentCode: string | null;
  name: string;
  /** The town (belde) a neighbourhood belongs to. */
  town: string | null;
  postalCodes: string[];
}
/** A place with everything above it. */
export interface PlaceMatch {
  place: Place;
  /** The top level first, the place itself last. */
  path: Place[];
}
/** How addresses of a country are asked for, checked and printed. */
export interface CountryProfile {
  country: string;
  levels: {
    level: AreaLevel;
    field: AreaField;
    label: {
      tr: string;
      en: string;
    };
    required: boolean;
    /** The name may be typed when the place is not in the list. */
    allowTyped: boolean;
  }[];
  postalCode: {
    used: boolean;
    required: boolean;
    pattern: string;
  };
  /** Printed lines with `{field}` parts, such as `{postalCode} {district} / {city}`. */
  lines: string[];
  source: {
    name: string;
    url: string;
    licence: string;
    date: string;
  };
}
/**
 * An address as every service saves it. The names are what is printed and sent; the codes are for
 * finding and reporting, and an address without them is valid.
 */
export interface PlainAddress {
  country: string;
  provinceCode?: string;
  districtCode?: string;
  neighborhoodCode?: string;
  city: string;
  district: string;
  neighborhood?: string;
  line1: string;
  line2?: string;
  postalCode?: string;
}
export type AddressIssueCode =
  'required' | 'unknown_code' | 'wrong_parent' | 'invalid_postal_code';
export interface AddressIssue {
  field: keyof PlainAddress;
  code: AddressIssueCode;
}
/** Something to tell about an address that is fine to save. */
export interface AddressNotice {
  field: keyof PlainAddress;
  /** The place is no longer under the one saved above it. */
  code: 'moved';
  /** The lowest place of the address with everything above it as it is today, the top level first. */
  path: Place[];
}
export type AddressCheck =
  /**
   * `address` has the names of the list and the codes that were left out. With `notices` it is as
   * it was given.
   */
  | {
      ok: true;
      address: PlainAddress;
      notices?: AddressNotice[];
    }
  | {
      ok: false;
      issues: AddressIssue[];
    };
export interface PlaceSearchOptions {
  level?: AreaLevel;
  /** Only places under this code. */
  within?: string;
  limit?: number;
}
/** Whoever holds the lists. This package only describes it. */
export interface AddressSource {
  countries(): Promise<
    {
      country: string;
      version: string;
      profile: CountryProfile;
    }[]
  >;
  /** The places right under `parent`; null for the top level. */
  children(country: string, parent: string | null): Promise<Place[]>;
  search(
    country: string,
    text: string,
    options?: PlaceSearchOptions,
  ): Promise<PlaceMatch[]>;
  check(address: PlainAddress): Promise<AddressCheck>;
}
