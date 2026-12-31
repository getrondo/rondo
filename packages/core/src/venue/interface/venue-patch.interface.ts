import type { LocatedVenueType } from '../type/located-venue.type.ts';

export interface VenuePatchInterface extends LocatedVenueType {
    readonly name?: string | undefined;
    readonly alias?: string | undefined;
    readonly active?: boolean | undefined;
}
