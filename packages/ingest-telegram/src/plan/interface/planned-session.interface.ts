import type { SessionStatusEnum, SportEnum } from '@rondo/contracts';
import type { CancellationFactInterface, LineupFactInterface } from '@rondo/core';
import type { SessionReviewEnum } from '@rondo/db';

export interface PlannedSessionInterface {
    readonly key: string;
    readonly localDate: string;
    readonly localTime: string;
    readonly statedTimes: readonly string[];
    readonly sport: SportEnum;
    readonly venueKey?: string | undefined;
    readonly capacityMax?: number | undefined;
    readonly fieldsPlanned?: number | undefined;
    readonly format?: string | undefined;
    readonly status: SessionStatusEnum.PLAYED | SessionStatusEnum.CANCELLED | SessionStatusEnum.OPEN;
    readonly cancelReason?: CancellationFactInterface['reason'] | undefined;
    readonly reviewReason?: SessionReviewEnum.UNCLEAR_CANCELLATION | undefined;
    readonly confidence: number;
    readonly title?: string | undefined;
    readonly pollMessageIds: readonly number[];
    readonly reservePollMessageIds: readonly number[];
    readonly lineup?: LineupFactInterface | undefined;
    readonly cancellationMessageId?: number | undefined;
}
