import type { VenueIdType } from '@rondo/contracts';
export interface VenueChoiceInterface {
    readonly id: VenueIdType;
    readonly name: string;
    readonly label: string;
    readonly located: boolean;
}
