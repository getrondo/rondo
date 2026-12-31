import type { EntryBodySchema } from '@rondo/contracts';

export interface WaitingInterface {
    readonly entryId: string;
    readonly by: string;
    readonly body: typeof EntryBodySchema.Type;
}
