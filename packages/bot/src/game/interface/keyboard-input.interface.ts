import type { NewGameButtonType } from '../type/new-game-button.type.ts';
import type { NewGameDataInterface } from './new-game-data.interface.ts';
import type { DraftSchema, LocaleEnum } from '@rondo/contracts';

export interface KeyboardInputInterface {
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly data: NewGameDataInterface;
    readonly locale: `${LocaleEnum}`;
    readonly button: NewGameButtonType;
}
