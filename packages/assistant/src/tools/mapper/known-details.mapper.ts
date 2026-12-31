import { isNotEmptyString, isDefined } from '@rnw-community/shared';

import type { VenueDetailsSchema } from '@rondo/contracts';
export const knownDetails = (details: {
    readonly [Key in keyof typeof VenueDetailsSchema.Type]?: (typeof VenueDetailsSchema.Type)[Key] | null;
}) => ({
    ...(isNotEmptyString(details.shortName) ? { shortName: details.shortName } : {}),
    ...(isNotEmptyString(details.station) ? { station: details.station } : {}),
    ...(isNotEmptyString(details.address) ? { address: details.address } : {}),
    ...(isDefined(details.district) ? { district: details.district } : {}),
    ...(isDefined(details.indoor) ? { indoor: details.indoor } : {})
});
