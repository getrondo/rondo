export interface FixtureFactInterface {
    readonly messageId: number;
    readonly localDate: string;
    readonly squadName: string;
    readonly competition?: string | undefined;
    readonly season: string;
    readonly opponent: string;
    readonly goalsFor: number;
    readonly goalsAgainst: number;
    readonly home: boolean;
}
