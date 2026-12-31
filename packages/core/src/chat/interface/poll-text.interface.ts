import type { PlaceBlockInterface } from './place-block.interface.ts';
import type { PollRouteInterface } from './poll-route.interface.ts';

export interface PollTextInterface {
    readonly question: string;
    readonly answers: readonly string[];
    readonly place: PlaceBlockInterface | null;
    readonly route: PollRouteInterface | null;
    readonly description: string | null;
    readonly descriptionText: string | null;
}
