import type { EntryIdType, PersonIdType, EntryBodySchema } from '@rondo/contracts';

export interface WaitingInterface {
    readonly entryId: EntryIdType;
    readonly by: PersonIdType;
    readonly body: typeof EntryBodySchema.Type;
}
