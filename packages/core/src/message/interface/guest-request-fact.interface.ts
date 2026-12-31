export interface GuestRequestFactInterface {
    readonly messageId: number;
    readonly userId: number;
    readonly replyTo?: number | undefined;
    readonly guests: number;
}
