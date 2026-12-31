import type { GameSizeInterface } from './game-size.interface.ts';

export interface GamePlanInterface extends GameSizeInterface {
    readonly localDate: string;
    readonly localTime: string;
    readonly venueId: string | null;
    readonly audience: readonly string[];
}
