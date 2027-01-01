import type { GameSizeInterface } from './game-size.interface.ts';
import type { VenueIdType } from '@rondo/contracts';

export interface GamePlanInterface extends GameSizeInterface {
    readonly localDate: string;
    readonly localTime: string;
    readonly venueId: VenueIdType | null;
    readonly audience: readonly string[];
}
