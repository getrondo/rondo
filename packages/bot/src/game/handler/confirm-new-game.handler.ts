import { isDefined } from '@rnw-community/shared';
import { quoted } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DecisionOutcomeService } from '../../approval/service/decision-outcome.service.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { plainReceipt } from '../screen/plain-receipt.screen.ts';
import { GameCreationService } from '../service/game-creation.service.ts';
import { GameDraftService } from '../service/game-draft.service.ts';
import { GameListService } from '../service/game-list.service.ts';
import { HomeService } from '../service/home.service.ts';
import { ReceiptService } from '../service/receipt.service.ts';
import { actionOf } from '../util/action-of.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { SessionIdType, DraftSchema } from '@rondo/contracts';
import type { adminState } from '@rondo/db';

interface FailedOutcome {
    readonly _tag: 'failed';
    readonly text: string;
    readonly uncertain: boolean;
}

const forwardLine = (
    user: MenuUserInterface,
    where: string,
    forwarded: { readonly _tag: 'done' } | { readonly _tag: 'asked'; readonly text: string } | FailedOutcome
): string => {
    if (forwarded._tag === 'asked') {
        return forwarded.text;
    }

    if (forwarded._tag === 'done') {
        return menuText(user.locale, 'forwardedTo', { where: escapeHtml(where) });
    }

    return forwarded.uncertain
        ? forwarded.text
        : menuText(user.locale, 'forwardFailed', { where: escapeHtml(where), reason: forwarded.text.replace(/^⚠️ /u, '') });
};

const failureOf = (outcome: { readonly _tag: 'done' } | FailedOutcome) => {
    if (outcome._tag === 'done') {
        return {};
    }

    return outcome.uncertain ? { warning: outcome.text, uncertain: true, notice: null } : { notice: outcome.text };
};

const resultLines = Effect.fn('Bot.resultLines')(function* (
    user: MenuUserInterface,
    draft: typeof DraftSchema.cases.new.Type,
    sessionId: SessionIdType
) {
    const { runConfirmed } = yield* DecisionOutcomeService;
    const [first, ...forwards] = draft.targets;
    const lines = [
        menuText(user.locale, isDefined(draft.sessionId) ? 'announced' : 'created', {
            where: escapeHtml(quoted(user.locale, first?.title ?? ''))
        })
    ];

    const other = yield* Effect.all(
        Array.from(forwards, chat =>
            Effect.gen(function* () {
                const where = quoted(user.locale, chat.title);
                const target = { where, isPrivate: false };
                const forwarded = yield* runConfirmed(
                    user,
                    { _tag: 'forward_poll', sessionId, chatId: chat.id, topicId: chat.topicId },
                    { summary: null, target }
                );
                return forwardLine(user, where, forwarded);
            })
        ),
        { concurrency: 1 }
    );

    return [...lines, ...other];
});

export const confirmNewGame = Effect.fn('Bot.confirmNewGame')(function* ({
    user,
    row,
    draft,
    tap
}: {
    readonly user: MenuUserInterface;
    readonly row: typeof adminState.$inferSelect;
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly tap: { readonly withPoll: boolean; readonly messageId: number };
}) {
    const { runConfirmed } = yield* DecisionOutcomeService;
    const { rememberDone, showAfterSuccess, showSelfReceipt, replyStale } = yield* ReceiptService;
    const { loadNewGameData } = yield* GameCreationService;

    const { homeScreen } = yield* HomeService;
    const { showScreen } = yield* PrivateChatService;
    const { gameCardPage } = yield* GameListService;
    const { presentNewGame } = yield* GameDraftService;

    const dialogService = yield* DialogService;

    const consumed = yield* dialogService.consume(user, row.revision);

    if (Option.isNone(consumed)) {
        return yield* replyStale(user, tap.messageId, String(row.revision));
    }

    const data = yield* loadNewGameData(user);
    const { messageId, withPoll } = tap;
    const [first] = draft.targets;
    const self = withPoll && (first?.id ?? data.selfChatId) === data.selfChatId;
    const target = { where: quoted(user.locale, first?.title ?? ''), isPrivate: self };
    const outcome = yield* runConfirmed(user, actionOf(draft, withPoll, data), { summary: withPoll ? draft.summary : null, target });

    if (outcome._tag === 'asked') {
        const rest = draft.targets.length > 1 ? [menuText(user.locale, 'askedRest')] : [];
        const home = yield* homeScreen(user);
        yield* showScreen(user.chatId, messageId, {
            text: [outcome.text, ...rest].join('\n'),
            keyboard: [...outcome.rows, ...home.keyboard]
        });

        return Option.none<string>();
    }

    const existing = outcome._tag === 'failed' && outcome.failure.code === 'game_exists' ? outcome.failure.sessionId : null;
    const at = { messageId, expected: consumed.value.revision };

    if (isDefined(existing)) {
        yield* rememberDone(user, at, { sessionId: existing, created: false, self: false, revision: String(row.revision) });
        const card = yield* gameCardPage(user, existing, { header: { text: menuText(user.locale, 'gameExists'), saysPoll: false } });
        yield* showScreen(user.chatId, messageId, card);

        return Option.none<string>();
    }

    if (outcome._tag === 'failed' || !isDefined(outcome.sessionId)) {
        yield* presentNewGame({ user, draft: { ...draft, ...failureOf(outcome) }, data, at });

        return Option.none<string>();
    }

    const done = { sessionId: outcome.sessionId, created: !isDefined(draft.sessionId), revision: String(row.revision) };

    if (self) {
        yield* rememberDone(user, at, { ...done, self: true });
        const status = done.created ? 'receiptMe' : 'sentMe';
        yield* showAfterSuccess({
            user,
            messageId,
            shown: showSelfReceipt(user, messageId, { sessionId: outcome.sessionId, status }),
            fallback: plainReceipt(user, outcome.sessionId, status)
        });

        return Option.none<string>();
    }

    yield* rememberDone(user, at, { ...done, self: false });
    const lines = withPoll ? yield* resultLines(user, draft, outcome.sessionId) : [menuText(user.locale, 'createdQuiet')];
    const card = gameCardPage(user, outcome.sessionId, { header: { text: lines.join('\n'), saysPoll: withPoll } });
    yield* showAfterSuccess({
        user,
        messageId,
        shown: card.pipe(Effect.flatMap(screen => showScreen(user.chatId, messageId, screen))),
        fallback: {
            ...plainReceipt(user, outcome.sessionId, 'changedDone'),
            text: lines.join('\n')
        }
    });

    return Option.none<string>();
});
