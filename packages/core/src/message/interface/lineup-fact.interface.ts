import type { LineupTeamInterface } from './lineup-team.interface.ts';

export interface LineupFactInterface {
    readonly messageId: number;
    readonly authorId?: number | undefined;
    readonly postedAt: Date;
    readonly postedDate: string;
    readonly localDate: string;
    readonly localTime?: string | undefined;
    readonly venueKey?: string | undefined;
    readonly title: string;
    readonly teams: readonly LineupTeamInterface[];
    readonly priceCents?: number | undefined;
}
