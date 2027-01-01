import type { ChatButtonType } from '../../@generic/type/chat-button.type.ts';
import type { LineupDeliveryStatusEnum } from '@rondo/db';

export interface PlannedDeliveryInterface {
    readonly chatId: bigint;
    readonly topicId: number | null;
    readonly title: string | null;
    readonly link?: ChatButtonType;
    readonly html: string;
    readonly text: string;
    readonly messageId: number | null;
    readonly stored: LineupDeliveryStatusEnum | 'busy' | null;
    readonly token: string | null;
    readonly isDue: boolean;
}
