import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';
import type { EntryType, GameRecordInterface, GameRulesType, TeamRowInterface } from '@rondo/board';
import type { PersonIdType, BoardViewSchema } from '@rondo/contracts';

export interface GameViewInterface {
    readonly game: SessionViewInterface;
    readonly teams: readonly { readonly ordinal: number; readonly badge: string }[];
    readonly players: (typeof BoardViewSchema.Type)['players'];
    readonly admins: ReadonlySet<PersonIdType>;
    readonly rules: GameRulesType;
    readonly entries: readonly EntryType[];
    readonly record: GameRecordInterface;
    readonly standings: readonly TeamRowInterface[];
    // The result an admin recorded for the ratings. It is not changed by taps of players
    readonly official: number | null;
}
