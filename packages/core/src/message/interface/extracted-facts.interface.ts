import type { AccountFactInterface } from './account-fact.interface.ts';
import type { AuthorFactInterface } from './author-fact.interface.ts';
import type { CancellationFactInterface } from './cancellation-fact.interface.ts';
import type { FixtureFactInterface } from './fixture-fact.interface.ts';
import type { GuestRequestFactInterface } from './guest-request-fact.interface.ts';
import type { LineupFactInterface } from './lineup-fact.interface.ts';
import type { PollFactInterface } from './poll-fact.interface.ts';
import type { PollPostFactInterface } from './poll-post-fact.interface.ts';
import type { PriceFactInterface } from './price-fact.interface.ts';

export interface ExtractedFactsInterface {
    readonly polls: readonly PollFactInterface[];
    readonly lineups: readonly LineupFactInterface[];
    readonly prices: readonly PriceFactInterface[];
    readonly cancellations: readonly CancellationFactInterface[];
    readonly fixtures: readonly FixtureFactInterface[];
    readonly authors: readonly AuthorFactInterface[];
    readonly accounts: readonly AccountFactInterface[];
    readonly guestRequests: readonly GuestRequestFactInterface[];
    readonly pollPosts: readonly PollPostFactInterface[];
}
