import { isDefined } from '@rnw-community/shared';
import { DraftSchema } from '@rondo/contracts';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { ruleChoice } from '../../record/util/rule-choice.util.ts';
import { GameCreationService } from '../service/game-creation.service.ts';
import { GameDraftService } from '../service/game-draft.service.ts';
import { HomeService } from '../service/home.service.ts';
import { ReceiptService } from '../service/receipt.service.ts';
import { applyOp } from '../util/apply-op.util.ts';
import { decodeNewDraft } from '../util/decode-new-draft.util.ts';

import { confirmNewGame } from './confirm-new-game.handler.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { newGameCallback } from '../../@generic/util/new-game-callback.util.ts';

const isRule = Schema.is(DraftSchema.cases.new.fields.rule);

const settingsTap = (
    user: MenuUserInterface,
    draft: typeof DraftSchema.cases.new.Type,
    tap: NonNullable<ReturnType<typeof newGameCallback.parse>>
): typeof DraftSchema.cases.new.Type | null => {
    if (tap.op === 'pf') {
        const fields = tap.arg === '2' ? 2 : 1;
        if (fields === draft.fields) {
            return draft;
        }
        return { ...draft, fields, chosenFields: true, sized: draft.custom, notice: null };
    }
    if (tap.op === 'rb' || !isDefined(draft.settings)) {
        const { rule: _rule, ...main } = draft;
        return { ...main, notice: null };
    }
    const [kind = '', index] = tap.arg.split('.');
    if (!isRule(kind)) {
        return null;
    }
    const input = { locale: user.locale, teamCount: 0, rules: draft.settings, kind, fields: draft.fields ?? 1 };
    const selected = ruleChoice.selected(input, index);
    if (!isDefined(selected)) {
        return isDefined(index) ? null : { ...draft, rule: kind, notice: null };
    }
    const { rule: _rule, ...main } = draft;
    return { ...main, ...ruleChoice.draftChange(input, selected.patch) };
};

export const newGameTap = Effect.fn('Bot.newGameTap')(function* (
    user: MenuUserInterface,
    tap: NonNullable<ReturnType<typeof newGameCallback.parse>>,
    messageId: number
) {
    const { replyStale } = yield* ReceiptService;
    const { homeScreen } = yield* HomeService;
    const { showScreen } = yield* PrivateChatService;
    const { loadNewGameData } = yield* GameCreationService;
    const { presentNewGame } = yield* GameDraftService;

    const dialogService = yield* DialogService;

    const { revision, op } = tap;
    const state = yield* dialogService.load(user.tgUserId, user.now);
    const draft = state.pipe(Option.flatMap(row => decodeNewDraft(row.draft)));
    const isCurrent = Option.exists(state, row => String(row.revision) === revision);

    if (
        Option.isNone(state) ||
        Option.isNone(draft) ||
        !(yield* dialogService.matchesMessage(user, state.value, { messageId, isCurrent }))
    ) {
        return yield* replyStale(user, messageId, revision);
    }

    const row = state.value;
    const sending = op === 'ok' || op === 'sv';
    if (sending && isCurrent) {
        const consumed = yield* dialogService.consume(user, row.revision);
        if (Option.isNone(consumed)) {
            return yield* replyStale(user, messageId, revision);
        }
        return yield* confirmNewGame({
            user,
            draft: draft.value,
            tap: { withPoll: op === 'ok', messageId, revision, expected: consumed.value.revision }
        });
    }
    if (op === 'x') {
        yield* dialogService.clear(user.tgUserId, { messageId, now: user.now });
        const home = yield* homeScreen(user);
        yield* showScreen(user.chatId, messageId, home);
        return Option.none<string>();
    }
    // A send from an older revision only redraws the current draft
    const data = yield* loadNewGameData(user);
    let next = sending || op === 'redraw' ? draft.value : applyOp(draft.value, tap, data);
    if (['r', 'rb', 'pf'].includes(op) && !isDefined(draft.value.sessionId) && isCurrent) {
        const changed = settingsTap(user, draft.value, tap);
        if (!isDefined(changed)) {
            return Option.some(menuText(user.locale, 'stale'));
        }
        next = changed;
        if (next === draft.value) {
            return Option.none<string>();
        }
    }
    yield* presentNewGame({ user, draft: next, data, at: { messageId, expected: row.revision } });
    return Option.none<string>();
});
