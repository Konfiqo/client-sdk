import type * as utils from '@konfiqo/utils/address';
import { expectTypeOf, it } from 'vitest';
import type * as sdk from './address-lists';

it('are the types of @konfiqo/utils/address', () => {
  expectTypeOf<sdk.AddressSource>().toEqualTypeOf<utils.AddressSource>();
  expectTypeOf<sdk.CountryProfile>().toEqualTypeOf<utils.CountryProfile>();
  expectTypeOf<sdk.PlaceMatch>().toEqualTypeOf<utils.PlaceMatch>();
  expectTypeOf<sdk.AddressCheck>().toEqualTypeOf<utils.AddressCheck>();
  expectTypeOf<sdk.PlainAddress>().toEqualTypeOf<utils.Address>();
});
