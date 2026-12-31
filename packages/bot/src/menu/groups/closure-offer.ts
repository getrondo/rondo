import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    ActionSummaryService,
    DecisionService,
    ProposalService,
    PollClosureService,
    formatSessionLabel,
    instantOf,
    addDays,
    PollPostService,
    SessionService,
    CommunityService,
    GroupSettingsService
} from '@rondo/core';
import { DbService, pendingAction } from '@rondo/db';
import { escapeHtml } from '@rondo/telegram';
import { and, eq, gte, sql } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { actionContextFor } from '../../context/action-context';
import { menuText } from '../menu-text';

import { sendTo, tellOwners } from './tell';

import type { ActionSchema, LocaleEnum } from '@rondo/contracts';

const offerMs = 30 * 24 * 60 * 60_000;

const hasOffer = Effect.fn('Bot.hasClosureOffer')(function* (action: typeof ActionSchema.Type, sessionId: string, tgUserId: bigint) {
    const db = yield* DbService;
    const now = yield* DateTime.nowAsDate;
    const offers = yield* db
        .select({ id: pendingAction.id })
        .from(pendingAction)
        .where(
            and(
                eq(pendingAction.kind, action._tag),
                eq(pendingAction.status, 'proposed'),
                eq(pendingAction.requestedByTgUserId, tgUserId),
                gte(pendingAction.expiresAt, now),
                sql`${pendingAction.payload} @> ${JSON.stringify({ sessionId, ...('isClosure' in action ? { isClosure: true } : {}) })}::jsonb`
            )
        );

    return isNotEmptyArray(offers);
});

// The gate kept the poll of a game open: the approver gets one button that closes it, and nothing more is written
export const offerClosure = Effect.fn('Bot.offerClosure')(function* (sessionId: string, deletes: boolean) {
    const actionSummaryService = yield* ActionSummaryService;
    const proposalService = yield* ProposalService;
    const decisionService = yield* DecisionService;

    const pollClosureService = yield* PollClosureService;
    const communityService = yield* CommunityService;
    const groupSettingsService = yield* GroupSettingsService;
    const sessionService = yield* SessionService;
    const pollPostService = yield* PollPostService;

    const game = yield* sessionService.get(sessionId);
    const closes = yield* pollPostService.closureOf(sessionId);

    if (Option.isNone(game) || !isNotEmptyArray(closes.pollIds)) {
        return;
    }

    const { communityId, localDate } = game.value;
    const { timezone } = yield* actionContextFor(communityId, 0n);
    const now = yield* DateTime.nowAsDate;
    const deletableMs = instantOf(addDays(localDate, 1), '00:00', timezone).getTime() - now.getTime();
    const isDeletion = deletes && deletableMs > 0;
    const where = yield* pollPostService.titlesOfChats(closes.chatIds).pipe(Effect.map(titles => escapeHtml(titles)));
    const linked = yield* communityService.linkedChatsOf(communityId);
    const isClosable = closes.chatIds.every(chatId => linked.some(chat => String(chat.chatId) === chatId));
    const approver = yield* groupSettingsService.approverOf(communityId).pipe(Effect.map(found => Option.getOrNull(found)));
    const textIn = (locale: `${LocaleEnum}`) =>
        menuText(locale, 'openPollLeft', { label: escapeHtml(formatSessionLabel(locale, game.value)), where });

    if (isDefined(approver) && isClosable) {
        const { tgUserId, locale } = approver;
        const action: typeof ActionSchema.Type = isDeletion
            ? { _tag: 'delete_session', sessionId, closes, isClosure: true }
            : { _tag: 'close_poll', sessionId, closes };

        const summary = yield* actionSummaryService.describe(action, locale, communityId);
        const windowMs = isDeletion ? deletableMs : offerMs;
        const propose = proposalService.propose({ communityId, tgUserId, action, summary, windowMs });
        const db = yield* DbService;
        const actionId = yield* db.withCommunityLock(
            { id: communityId },
            hasOffer(action, sessionId, tgUserId).pipe(Effect.flatMap(isOffered => (isOffered ? Effect.succeed(null) : propose)))
        );

        if (!isDefined(actionId)) {
            return;
        }

        const button = { text: menuText(locale, isDeletion ? 'openPollDelete' : 'openPollClose'), callback_data: `act:${actionId}:y` };

        // A deadline during a rate-limit wait must not block a fresh offer for 30 days
        const isDelivered = yield* sendTo(tgUserId, locale, () => ({ text: textIn(locale), keyboard: [[button]] })).pipe(
            Effect.onError(() => decisionService.closeUnheard(actionId).pipe(Effect.ignore))
        );

        if (isDelivered) {
            return;
        }

        yield* decisionService.closeUnheard(actionId);
    }

    // Without a button it is told once per game, and the job offers it again
    if (!(yield* pollClosureService.claimNotice(communityId, sessionId))) {
        return;
    }

    const screenIn = (locale: `${LocaleEnum}`) => ({ text: textIn(locale), keyboard: [] });
    const isHeard = isDefined(approver) && !isClosable && (yield* sendTo(approver.tgUserId, approver.locale, screenIn));

    if (!isHeard) {
        yield* tellOwners(screenIn);
    }
});
