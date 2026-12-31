import type { PlannedSessionInterface } from './planned-session.interface.ts';
import type { PriceFactInterface, FixtureFactInterface, ExtractedFactsInterface } from '@rondo/core';

interface PlannedPrice {
    readonly appliesTo: PriceFactInterface['appliesTo'];
    readonly venueKey?: string | undefined;
    readonly amountCents: number;
    readonly from: string;
    readonly to?: string | undefined;
}

export interface ImportPlanInterface {
    readonly sessions: readonly PlannedSessionInterface[];
    readonly prices: readonly PlannedPrice[];
    readonly fixtures: readonly FixtureFactInterface[];
    readonly facts: ExtractedFactsInterface;
}
