export interface PollPostFactInterface {
    readonly messageId: number;
    readonly postedAt: Date;
    readonly answers: number;
    readonly isReserve: boolean;
}
