import type { ActionFailureSchema } from '@rondo/contracts';

type DeliveryStatus = 'sent' | 'edited' | 'unchanged' | 'refused' | 'uncertain' | 'busy';

export interface DeliveryOutcomeInterface {
    readonly chatId: bigint;
    readonly title: string | null;
    readonly status: DeliveryStatus;
    readonly failure: typeof ActionFailureSchema.Type | null;
    readonly isEdit: boolean;
}
