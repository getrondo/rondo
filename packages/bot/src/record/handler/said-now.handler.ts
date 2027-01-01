import * as Effect from 'effect/Effect';

import { recordText } from '../util/record-text.util.ts';

import type { RecordTapInterface } from '../interface/record-tap.interface.ts';
import type { EntryBodySchema } from '@rondo/contracts';
import type { GameViewInterface } from '@rondo/core';

export const saidNow = Effect.fn('Bot.saidNow')(function* (
    { id, add, user }: RecordTapInterface,
    body: typeof EntryBodySchema.Type,
    isCurrent?: (view: GameViewInterface) => boolean
) {
    const view = yield* add(body, isCurrent);
    const accepted = view.entries.some(entry => entry.id === id);
    const waiting = view.record.waiting.some(({ entryId }) => entryId === id);
    const receipt = waiting ? 'asked' : 'saved';

    return { view, accepted, waiting, toast: recordText(user.locale, accepted ? receipt : 'changed') };
});
