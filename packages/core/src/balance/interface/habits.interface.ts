export interface HabitsInterface {
    readonly habits: ReadonlyMap<string, number>;
    readonly recent: ReadonlyMap<string, number>;
    readonly short: ReadonlyMap<string, number>;
}
