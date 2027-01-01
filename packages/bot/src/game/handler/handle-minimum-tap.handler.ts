import { isDefined } from '@rnw-community/shared';
import { isClosed, minimumOf, type SessionViewInterface } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { GameActionService } from '../service/game-action.service.ts';
import { GameEditService } from '../service/game-edit.service.ts';
import { decodeGameDraft } from '../util/decode-game-draft.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';

export const handleMinimumTap = Effect.fn('Bot.handleMinimumTap')(function* (
    user: MenuUserInterface,
    game: SessionViewInterface,
    { args, messageId, op }: { readonly args: readonly string[]; readonly messageId: number; readonly op: 'zi' | 'zm' }
) {
    const { showConfirm, showGameList } = yield* GameEditService;
    const { runGameAction } = yield* GameActionService;
    const dialogs = yield* DialogService;
    const { capacityMin, capacityMax, fieldsPlanned, id: sessionId } = game;
    const stale = Option.some(menuText(user.locale, 'stale'));
    if (isClosed(game.status)) {
        return stale;
    }
    if (op === 'zm') {
        yield* showConfirm({
            user,
            proposed: { _tag: 'update_session', sessionId, notify: true, reminder: true },
            at: { messageId, expected: null }
        });
        return Option.none<string>();
    }

    const [arg = '', revision, seen, maximum] = args;
    const minimum = minimumOf(capacityMin, capacityMax, fieldsPlanned);
    const state = yield* dialogs.load(user.tgUserId, user.now);
    const current = state.pipe(
        Option.filter(row => String(row.revision) === revision),
        Option.flatMap(row => decodeGameDraft(row.draft)),
        Option.filter(draft => draft.view === 'size' && draft.sessionId === sessionId)
    );
    if (
        Option.isNone(current) ||
        Option.isNone(state) ||
        !(yield* dialogs.matchesMessage(user, state.value, { messageId, isCurrent: true }))
    ) {
        return stale;
    }
    if (String(minimum) !== seen || maximum !== String(capacityMax ?? 0)) {
        yield* showGameList({
            user,
            game,
            list: { view: 'size', page: 0, notice: 'stale', at: { messageId, expected: Number(revision) } }
        });
        return Option.none<string>();
    }
    if (!isDefined(revision) || !/^[1-9]\d?$/u.test(arg) || Math.abs(Number(arg) - minimum) !== 1) {
        return stale;
    }
    const proposed = { _tag: 'update_session', sessionId, capacityMin: Number(arg), notify: true } as const;
    if (isDefined(capacityMax) && proposed.capacityMin > capacityMax) {
        yield* showConfirm({ user, proposed, at: { messageId, expected: Number(revision) } });
        return Option.none<string>();
    }
    const consumed = yield* dialogs.consume(user, Number(revision));
    if (Option.isNone(consumed)) {
        return stale;
    }
    // No maximum change or promotions to preview. Keep the limits from this tap until the locked update.
    return yield* runGameAction(
        user,
        { ...proposed, notify: false, seen: { capacityMin, capacityMax, customCapacity: game.customCapacity } },
        { messageId, after: 'minimum', revision, expected: null }
    );
});
