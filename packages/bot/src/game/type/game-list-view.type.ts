import type { DraftSchema } from '@rondo/contracts';

export type GameListViewType = Exclude<(typeof DraftSchema.cases.game.Type)['view'], 'confirm'>;
