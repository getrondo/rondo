import { isNotEmptyString } from '@rnw-community/shared';
import { ActionSchema, AwaitingEnum, DraftSchema } from '@rondo/contracts';
import * as Schema from 'effect/Schema';

export const decodeGameDraft = Schema.decodeUnknownOption(DraftSchema.cases.game);
export const decodeAction = Schema.decodeUnknownOption(ActionSchema);

export const sessionOf = (action: typeof ActionSchema.Type): string =>
    'sessionId' in action && isNotEmptyString(action.sessionId) ? action.sessionId : '';

export type GameListView = Exclude<(typeof DraftSchema.cases.game.Type)['view'], 'confirm'>;

export const listViews: Readonly<Record<string, GameListView>> = {
    t: 'time',
    dd: 'day',
    v: 'place',
    vl: 'venues',
    vn: 'venue_name',
    z: 'size',
    x: 'cancel'
};

export const awaitingOfView: Partial<Record<(typeof DraftSchema.cases.game.Type)['view'], AwaitingEnum>> = {
    time: AwaitingEnum.TIME,
    day: AwaitingEnum.DATE,
    size: AwaitingEnum.SIZE,
    venue_name: AwaitingEnum.VENUE_NAME
};
