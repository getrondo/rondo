export interface PersonPollInterface {
    readonly pollId: string;
    readonly source: 'imported' | 'bot';
    readonly kind: 'participation' | 'reserve' | 'other';
    readonly answers: number;
    readonly choice: string;
    readonly sessionId: string | null;
    readonly postedOn: string;
}
