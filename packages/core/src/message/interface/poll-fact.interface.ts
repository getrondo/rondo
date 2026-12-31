import type { SportEnum } from '@rondo/contracts';

export interface PollFactInterface {
    readonly messageId: number;
    readonly postedAt: Date;
    readonly localDate: string;
    readonly localTime?: string | undefined;
    readonly venueKey?: string | undefined;
    readonly sport: `${SportEnum}`;
    readonly capacityMax?: number | undefined;
    readonly fieldsPlanned?: number | undefined;
    readonly format?: string | undefined;
    readonly isReserve: boolean;
    readonly isChoice: boolean;
    readonly isGame: boolean;
    readonly isDateChoice: boolean;
    readonly joinDates: readonly string[];
    readonly yesVoters: number;
    readonly title: string;
    readonly confidence: number;
}
