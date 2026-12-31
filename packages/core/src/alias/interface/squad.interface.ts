export interface SquadInterface {
    readonly sessionId: string;
    readonly date: string;
    readonly yes: ReadonlySet<string> | null;
}
