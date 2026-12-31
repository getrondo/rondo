import { randomUUID } from 'node:crypto';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { resolveLocale, type EntryBodySchema } from '@rondo/contracts';
import {
    PostDeliveryService,
    plainText,
    TelegramAccountService,
    CommunityService,
    winnerOf,
    type GameViewInterface,
    GameRecordService
} from '@rondo/core';
import { TelegramService, type CallbackQueryType } from '@rondo/telegram';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import { v5 as uuidv5 } from 'uuid';

import { closeCard, editCard, sendCard } from '../../context/private-chat';
import { fromShortId } from '../../utils/from-short-id.util';
import { failureText } from '../failure-text';
import { menuText } from '../menu-text';

import { refreshPost } from './deliver-post';
import { parseRecordData } from './record-callback';
import { agreeCard, goalsCard, pairsCard, playersCard, removeCard, resultCard, scoreCard, type CardUser } from './record-cards';
import { scoreLabel } from './record-post';
import { recordText } from './record-text';

import type { Screen } from '../screen.interface';
import type { PairType } from '@rondo/board';

interface Answer {
    readonly screen?: Screen | 'close';
    readonly toast?: string;
}

interface Tap {
    readonly view: GameViewInterface;
    readonly user: CardUser;
    readonly args: readonly string[];
    readonly id: string;
    readonly add: (body: typeof EntryBodySchema.Type) => ReturnType<GameRecordService['Service']['addEntries']>;
}

const notModified = /message is not modified/iu;

// Telegram may deliver one tap twice, and it must stay one entry
const entryIdOf = (queryId: string): string => uuidv5(queryId, uuidv5.URL);

const pairOf = (raw: string | undefined): PairType | null => {
    const [left, right] = (raw ?? '').split('-').map(Number);

    return isDefined(left) && isDefined(right) && Number.isInteger(left) && Number.isInteger(right) ? [left, right] : null;
};

const saidNow = Effect.fn('Bot.saidNow')(function* ({ id, add, user }: Tap, body: typeof EntryBodySchema.Type) {
    const view = yield* add(body);
    const isAsked = view.record.waiting.some(({ entryId }) => entryId === id);

    return { view, toast: recordText(user.locale, isAsked ? 'asked' : 'saved') };
});

const chooseWinner = Effect.fn('Bot.chooseWinner')(function* (tap: Tap) {
    const { view, user, args } = tap;
    const team = Number(args[0]);

    if (isDefined(view.official)) {
        return { toast: recordText(user.locale, 'officialKept') };
    }

    // The points already say it, or somebody did
    if (winnerOf(view) === team && !isNotEmptyArray(view.record.waiting)) {
        return { toast: recordText(user.locale, 'saved') };
    }

    const { toast } = yield* saidNow(tap, { kind: 'winner', team });

    return { toast };
});

const chooseGoals = Effect.fn('Bot.chooseGoals')(function* (tap: Tap) {
    const { user, args } = tap;
    const playerId = isDefined(args[1]) ? fromShortId(args[1]) : user.personId;

    if (!isDefined(playerId)) {
        return { toast: menuText(user.locale, 'stale') };
    }

    const { view, toast } = yield* saidNow(tap, { kind: 'total', playerId, goals: Number(args[0]) });

    return { toast, screen: goalsCard(view, user, playerId) };
});

const saveMatch = Effect.fn('Bot.saveMatch')(function* (tap: Tap) {
    const { user, args } = tap;
    const teams = pairOf(args[0]);
    const matchId = fromShortId(args[3] ?? '');
    const goals: PairType = [Number(args[1]), Number(args[2])];

    if (!isDefined(teams) || !isDefined(matchId)) {
        return { toast: menuText(user.locale, 'stale') };
    }

    const { view, toast } = yield* saidNow(tap, { kind: 'score', matchId, teams, goals, field: 1 });
    const note = recordText(user.locale, 'added', { match: scoreLabel(view, { teams, score: goals }) });

    return { toast, screen: pairsCard(view, user, { matchId: randomUUID(), addedId: matchId, note }) };
});

const removeMatch = Effect.fn('Bot.removeMatch')(function* (tap: Tap) {
    const targetId = fromShortId(tap.args[0] ?? '');

    if (!isDefined(targetId)) {
        return { toast: menuText(tap.user.locale, 'stale') };
    }

    const match = tap.view.record.matches.find(({ id }) => id === targetId);
    const { view, toast } = yield* saidNow(tap, { kind: 'remove', targetId });
    const isGone = isDefined(match) && !view.record.matches.some(({ id }) => id === targetId);
    const note = isGone ? recordText(tap.user.locale, 'removed', { match: scoreLabel(view, match) }) : '';

    return { toast, screen: pairsCard(view, tap.user, { matchId: randomUUID(), note }) };
});

const agree = Effect.fn('Bot.agree')(function* (tap: Tap) {
    const entryId = fromShortId(tap.args[0] ?? '');
    const waiting = tap.view.record.waiting.find(entry => entry.entryId === entryId);

    if (!isDefined(waiting)) {
        return { toast: recordText(tap.user.locale, 'nothingWaits'), screen: agreeCard(tap.view, tap.user) };
    }

    const { view, toast } = yield* saidNow(tap, waiting.body);

    return { toast, screen: agreeCard(view, tap.user) };
});

const decline = Effect.fn('Bot.decline')(function* (tap: Tap) {
    const entryId = fromShortId(tap.args[0] ?? '');

    if (!isDefined(entryId)) {
        return { toast: menuText(tap.user.locale, 'stale') };
    }

    const { view, toast } = yield* saidNow(tap, { kind: 'decline', entryId });

    return { toast, screen: agreeCard(view, tap.user) };
});

const scoreStep = ({ view, user, args }: Tap, isSecond: boolean): Answer => {
    const teams = pairOf(args[0]);
    const matchId = fromShortId(args[isSecond ? 2 : 1] ?? '');

    return isDefined(teams) && isDefined(matchId)
        ? { screen: scoreCard(view, user, { teams, first: isSecond ? Number(args[1]) : null, matchId }) }
        : { toast: menuText(user.locale, 'stale') };
};

const mostListed = 3;

const resultStep = (tap: Tap): Answer => {
    const teams = pairOf(tap.args[0]);
    const matchId = fromShortId(tap.args[1] ?? '');
    const { goalLimit } = tap.view.rules;

    return isDefined(teams) && isDefined(matchId) && isDefined(goalLimit) && goalLimit <= mostListed
        ? { screen: resultCard(tap.view, tap.user, { teams, matchId, limit: goalLimit }) }
        : scoreStep(tap, false);
};

const answerTo = (op: string, tap: Tap) => {
    const { view, user, args } = tap;
    const show = (screen: Screen) => Effect.succeed<Answer>({ screen });

    switch (op) {
        case 'w': {
            return chooseWinner(tap);
        }
        case 'g': {
            return show(goalsCard(view, user, user.personId));
        }
        case 'n': {
            return chooseGoals(tap);
        }
        case 'm': {
            return show(goalsCard(view, user, fromShortId(args[1] ?? '') ?? user.personId, args[0] === '1'));
        }
        case 'p': {
            return show(playersCard(view, user, Number(args[0] ?? 0) || 0));
        }
        case 'q': {
            return show(goalsCard(view, user, fromShortId(args[0] ?? '') ?? user.personId));
        }
        case 'a': {
            return show(pairsCard(view, user, { matchId: randomUUID() }));
        }
        case 'b': {
            return Effect.succeed(resultStep(tap));
        }
        case 'f': {
            return Effect.succeed(scoreStep(tap, false));
        }
        case 'c': {
            return Effect.succeed(scoreStep(tap, true));
        }
        case 's': {
            return saveMatch(tap);
        }
        case 'd': {
            return show(removeCard(view, user));
        }
        case 'e': {
            return removeMatch(tap);
        }
        case 'o': {
            return show(agreeCard(view, user));
        }
        case 'y': {
            return agree(tap);
        }
        case 'z': {
            return decline(tap);
        }
        default: {
            return Effect.succeed<Answer>({ screen: 'close' });
        }
    }
};

const writingOps = new Set(['w', 'n', 's', 'e', 'y', 'z']);

const showAnswer = Effect.fn('Bot.showRecordCard')(function* (query: CallbackQueryType, screen: Screen | 'close') {
    const { message, from } = query;

    if (!isDefined(message)) {
        return;
    }

    const card = { chatId: message.chat.id, tgUserId: from.id, cardId: message.ephemeral_message_id ?? 0 };

    if (screen === 'close') {
        yield* closeCard(card);

        return;
    }

    const options = { parse_mode: 'HTML' as const, reply_markup: { inline_keyboard: screen.keyboard } };

    yield* isDefined(message.ephemeral_message_id)
        ? editCard(card, screen.text, options)
        : sendCard(message.chat.id, query.id, screen.text, options);
});

const recordTap = Effect.fn('Bot.recordTap')(function* (query: CallbackQueryType) {
    const gameRecordService = yield* GameRecordService;
    const postDeliveryService = yield* PostDeliveryService;
    const communityService = yield* CommunityService;
    const telegramAccountService = yield* TelegramAccountService;

    const locale = resolveLocale(query.from.language_code);
    const parsed = parseRecordData(query.data ?? '');
    const chatId = query.message?.chat.id;

    if (!isDefined(parsed) || !isDefined(chatId)) {
        return menuText(locale, 'stale');
    }

    const { sessionId, op, args } = parsed;
    const now = yield* DateTime.nowAsDate;
    const view = yield* gameRecordService.load(sessionId);
    const chat = yield* communityService.findLinkedChat(BigInt(chatId));

    if (!Option.exists(chat, ({ communityId }) => communityId === view.game.communityId)) {
        return menuText(locale, 'stale');
    }

    const tapped = yield* telegramAccountService.personIdOf(BigInt(query.from.id));
    const personId = yield* gameRecordService.requireRecorder(view, tapped);

    if (isDefined(query.message) && !isDefined(query.message.ephemeral_message_id)) {
        yield* postDeliveryService.adopt(sessionId, BigInt(chatId), query.message.message_id);
    }

    const id = entryIdOf(query.id);
    const add = (body: typeof EntryBodySchema.Type) =>
        gameRecordService.addEntries({ sessionId, personId, now, entries: [{ id, happenedAt: now, body }] });
    const answer: Answer = yield* answerTo(op, { view, user: { locale, personId }, args, id, add });
    const shown = isDefined(answer.screen)
        ? showAnswer(query, answer.screen).pipe(
              Effect.catchTag('TelegramApiError', error =>
                  notModified.test(error.description) ? Effect.void : Effect.logWarning('[record] card not shown', error.description)
              )
          )
        : Effect.void;
    const refreshed = writingOps.has(op)
        ? refreshPost(sessionId).pipe(Effect.catchCause(cause => Effect.logError('[record] post not refreshed', cause)))
        : Effect.void;
    yield* Effect.all([shown, refreshed], { concurrency: 2, discard: true });

    return answer.toast;
});

export const handleRecordTap = Effect.fn('Bot.handleRecordTap')(function* (query: CallbackQueryType) {
    const telegram = yield* TelegramService;
    const locale = resolveLocale(query.from.language_code);
    const toast = yield* recordTap(query).pipe(
        Effect.catchTag('ActionFailedError', error => Effect.succeed(plainText(failureText(locale, error.failure).text)))
    );
    yield* telegram
        .call('answerCallbackQuery', api => api.answerCallbackQuery(query.id, isDefined(toast) ? { text: toast } : {}))
        .pipe(Effect.ignore);
});
