export interface VoteMatchInterface {
    readonly aliasId: string;
    readonly personId: string;
    readonly sessionIds: readonly string[];
    readonly games: number;
    readonly shared: number;
    readonly score: number;
    readonly margin: number;
    readonly mutual: boolean;
    readonly conflict: boolean;
}
