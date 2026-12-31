import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { BoardRequestSchema, resolveLocale, type BoardAnswerSchema, type BoardViewSchema, type LocaleEnum } from '@rondo/contracts';
import {
    ActionFailedError,
    formatSessionLabel,
    digestOf,
    TelegramAccountService,
    type GameViewInterface,
    GameRecordService,
    teamName
} from '@rondo/core';
import { verifyInitData } from '@rondo/telegram';
import * as Config from 'effect/Config';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { fromShortId } from '../utils/from-short-id.util';

const decodeRequest = Schema.decodeUnknownEffect(BoardRequestSchema);

const boardOf = (view: GameViewInterface, me: string, locale: `${LocaleEnum}`): typeof BoardViewSchema.Type => ({
    title: formatSessionLabel(locale, view.game),
    me,
    isAdmin: view.admins.has(me),
    teams: view.teams.map(({ ordinal, badge }, index) => ({ ordinal, badge, name: teamName(locale, badge, index) })),
    players: view.players,
    rules: view.rules,
    entries: view.entries
});

// Opens the live board, takes what a phone collected, and tells it what everybody else did
export const answerBoard = Effect.fn('Bot.answerBoard')(function* (raw: unknown) {
    const gameRecordService = yield* GameRecordService;
    const telegramAccountService = yield* TelegramAccountService;

    const request = yield* decodeRequest(raw);
    const token = yield* Config.Redacted('TELEGRAM_BOT_TOKEN');
    const now = yield* DateTime.nowAsDate;
    const user = yield* verifyInitData(request.initData, token, now);
    const sessionId = fromShortId(request.gameId);

    if (!isDefined(sessionId)) {
        return yield* ActionFailedError.make({ failure: { code: 'session_not_found' } });
    }

    const personId = yield* telegramAccountService.personIdOf(user.tgUserId);
    const entries = request.entries.map(({ id, happenedAt, body }) => ({ id, body, happenedAt: new Date(happenedAt) }));
    const view = isNotEmptyArray(entries)
        ? yield* gameRecordService.addEntries({ sessionId, personId, now, entries })
        : yield* gameRecordService.load(sessionId);
    const me = yield* gameRecordService.requireRecorder(view, personId);
    const board = boardOf(view, me, resolveLocale(user.languageCode));
    const mark = digestOf(board);
    const answer: typeof BoardAnswerSchema.Type = { mark, board: mark === request.mark ? null : board };

    return { sessionId, answer, isChanged: isNotEmptyArray(entries) };
});
