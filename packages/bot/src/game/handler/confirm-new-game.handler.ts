import { isDefined } from '@rnw-community/shared';
import { quoted } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DecisionOutcomeService } from '../../approval/service/decision-outcome.service.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { gameOfferScreen } from '../screen/game-offer.screen.ts';
import { offerReceipt } from '../screen/offer-receipt.screen.ts';
import { plainReceipt } from '../screen/plain-receipt.screen.ts';
import { GameCreationService } from '../service/game-creation.service.ts';
import { GameDraftService } from '../service/game-draft.service.ts';
import { GameListService } from '../service/game-list.service.ts';
import { HomeService } from '../service/home.service.ts';
import { ReceiptService } from '../service/receipt.service.ts';
import { actionOf } from '../util/action-of.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { SessionIdType, DraftSchema } from '@rondo/contracts';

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
    draft,
    tap
}: {
    readonly user: MenuUserInterface;
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly tap:
        | { readonly withPoll: true; readonly messageId: number; readonly offerAt: Date }
        | { readonly withPoll: boolean; readonly messageId: number; readonly revision: string; readonly expected: number };
}) {
    const { runConfirmed } = yield* DecisionOutcomeService;
    const { rememberDone, showAfterSuccess, showSelfReceipt } = yield* ReceiptService;
    const { loadNewGameData } = yield* GameCreationService;

    const { homeScreen } = yield* HomeService;
    const { showScreen } = yield* PrivateChatService;
    const { gameCardPage } = yield* GameListService;
    const { presentNewGame, previewOf } = yield* GameDraftService;
    const { restoreOffer } = yield* DialogService;

    const data = yield* loadNewGameData(user);
    const { messageId, withPoll } = tap;
    const offerAt = 'offerAt' in tap ? tap.offerAt : null;
    const [first] = draft.targets;
    const self = withPoll && (first?.id ?? data.selfChatId) === data.selfChatId;
    const target = { where: quoted(user.locale, first?.title ?? ''), isPrivate: self };
    const action = actionOf(draft, withPoll, data);
    const request = isDefined(offerAt) && action._tag === 'create_session' ? { ...action, offered: true } : action;
    const outcome = yield* runConfirmed(user, request, { summary: withPoll ? draft.summary : null, target });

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
    const receipt = (card: ReturnType<typeof plainReceipt>, sessionId: SessionIdType) =>
        isDefined(offerAt) ? offerReceipt(user, card.text, sessionId) : card;

    if (isDefined(existing)) {
        if ('revision' in tap) {
            yield* rememberDone(user, tap, { sessionId: existing, created: false, self: false, revision: tap.revision });
        }
        const text = isDefined(offerAt) ? menuText(user.locale, 'offerExists') : menuText(user.locale, 'gameExists');
        const card = yield* gameCardPage(user, existing, { header: { text, saysPoll: false } });
        yield* showScreen(user.chatId, messageId, receipt(card, existing));

        return Option.none<string>();
    }

    // A definite refusal can be retried on the offer without taking over an unrelated dialog
    const showFailedOffer = Effect.fn('Bot.showFailedOffer')(function* ({ text, uncertain }: FailedOutcome) {
        if (uncertain || !isDefined(offerAt)) {
            yield* showScreen(user.chatId, messageId, { text, keyboard: [] });
            return;
        }
        const preview = yield* previewOf(user, draft);
        const screen = gameOfferScreen({ user, draft, data, startsAt: offerAt, preview });
        yield* restoreOffer(user, offerAt, draft);
        yield* showScreen(user.chatId, messageId, { ...screen, text: `${text}\n\n${screen.text}` });
    });

    if (outcome._tag === 'failed' || !isDefined(outcome.sessionId)) {
        if ('revision' in tap) {
            yield* presentNewGame({ user, draft: { ...draft, ...failureOf(outcome) }, data, at: tap });
        } else if (outcome._tag === 'failed') {
            yield* showFailedOffer(outcome);
        }
        return Option.none<string>();
    }

    const done = { sessionId: outcome.sessionId, created: !isDefined(draft.sessionId) };

    if ('revision' in tap) {
        yield* rememberDone(user, tap, { ...done, self, revision: tap.revision });
    }
    if (self) {
        const status = done.created ? 'receiptMe' : 'sentMe';
        yield* showAfterSuccess({
            user,
            messageId,
            shown: showSelfReceipt(user, messageId, { sessionId: outcome.sessionId, status }),
            fallback: plainReceipt(user, outcome.sessionId, status)
        });

        return Option.none<string>();
    }

    const lines = withPoll ? yield* resultLines(user, draft, outcome.sessionId) : [menuText(user.locale, 'createdQuiet')];
    const text = lines.join('\n');
    const card = gameCardPage(user, outcome.sessionId, { header: { text, saysPoll: withPoll } });
    yield* showAfterSuccess({
        user,
        messageId,
        shown: card.pipe(Effect.flatMap(screen => showScreen(user.chatId, messageId, receipt(screen, done.sessionId)))),
        fallback: receipt({ ...plainReceipt(user, done.sessionId, 'changedDone'), text }, done.sessionId)
    });

    return Option.none<string>();
});
