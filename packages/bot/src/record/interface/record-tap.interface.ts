import type { CardUserInterface } from './card-user.interface.ts';
import type { EntryIdType, EntryBodySchema } from '@rondo/contracts';
import type { GameViewInterface, GameRecordService } from '@rondo/core';

export interface RecordTapInterface {
    readonly view: GameViewInterface;
    readonly user: CardUserInterface;
    readonly args: readonly string[];
    readonly id: EntryIdType;
    readonly add: (
        body: typeof EntryBodySchema.Type,
        isCurrent?: (view: GameViewInterface) => boolean
    ) => ReturnType<GameRecordService['Service']['addEntries']>;
}
