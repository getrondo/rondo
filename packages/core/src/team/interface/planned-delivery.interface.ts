export interface PlannedDeliveryInterface {
    readonly chatId: bigint;
    readonly topicId: number | null;
    readonly title: string | null;
    readonly html: string;
    readonly text: string;
    readonly messageId: number | null;
    readonly stored: 'claimed' | 'busy' | 'sent' | 'uncertain' | 'refused' | null;
    readonly token: string | null;
    readonly isDue: boolean;
}
