import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { BoardRequestSchema, resolveLocale, type BoardAnswerSchema, type BoardViewSchema, type LocaleEnum } from '@rondo/contracts';
import { ActionFailedError } from '@rondo/core/error/action-failed.error';
import { formatSessionLabel } from '@rondo/core/i18n/messages';
import { personIdOfTelegramUser } from '@rondo/core/identity/telegram-user';
import { addEntries, loadGame, requireRecorder, type GameView } from '@rondo/core/record/game-record.service';
import { teamName } from '@rondo/core/teams/lineup-post';
import { digestOf } from '@rondo/core/utils/digest-of.util';
import { verifyInitData } from '@rondo/telegram/mini-app/verify-init-data';
import * as Config from 'effect/Config';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { fromShortId } from '../utils/from-short-id.util';

const decodeRequest = Schema.decodeUnknownEffect(BoardRequestSchema);

const boardOf = (view: GameView, me: string, locale: `${LocaleEnum}`): typeof BoardViewSchema.Type => ({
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
    const request = yield* decodeRequest(raw);
    const token = yield* Config.Redacted('TELEGRAM_BOT_TOKEN');
    const now = yield* DateTime.nowAsDate;
    const user = yield* verifyInitData(request.initData, token, now);
    const sessionId = fromShortId(request.gameId);

    if (!isDefined(sessionId)) {
        return yield* ActionFailedError.make({ failure: { code: 'session_not_found' } });
    }

    const personId = yield* personIdOfTelegramUser(user.tgUserId);
    const entries = request.entries.map(({ id, happenedAt, body }) => ({ id, body, happenedAt: new Date(happenedAt) }));
    const view = isNotEmptyArray(entries) ? yield* addEntries({ sessionId, personId, now, entries }) : yield* loadGame(sessionId);
    const me = yield* requireRecorder(view, personId);
    const board = boardOf(view, me, resolveLocale(user.languageCode));
    const mark = digestOf(board);
    const answer: typeof BoardAnswerSchema.Type = { mark, board: mark === request.mark ? null : board };

    return { sessionId, answer, isChanged: isNotEmptyArray(entries) };
});
