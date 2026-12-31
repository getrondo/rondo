export interface RecordedGoalInterface {
    readonly id: string;
    readonly by: string;
    readonly side: 0 | 1;
    readonly scorerId: string | null;
    readonly assistId: string | null;
}
