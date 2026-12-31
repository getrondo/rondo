import type { SportEnum } from '@rondo/contracts';
import type { CancellationFactInterface, LineupFactInterface } from '@rondo/core';

export interface PlannedSessionInterface {
    readonly key: string;
    readonly localDate: string;
    readonly localTime: string;
    readonly statedTimes: readonly string[];
    readonly sport: `${SportEnum}`;
    readonly venueKey?: string | undefined;
    readonly capacityMax?: number | undefined;
    readonly fieldsPlanned?: number | undefined;
    readonly format?: string | undefined;
    readonly status: 'played' | 'cancelled' | 'open';
    readonly cancelReason?: CancellationFactInterface['reason'] | undefined;
    readonly reviewReason?: 'unclear_cancellation' | undefined;
    readonly confidence: number;
    readonly title?: string | undefined;
    readonly pollMessageIds: readonly number[];
    readonly reservePollMessageIds: readonly number[];
    readonly lineup?: LineupFactInterface | undefined;
    readonly cancellationMessageId?: number | undefined;
}
