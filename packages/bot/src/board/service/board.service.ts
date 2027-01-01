import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    type PersonIdType,
    SessionIdSchema,
    type SessionIdType,
    BoardRequestSchema,
    type LocaleEnum,
    type BoardViewSchema,
    resolveLocale,
    type BoardAnswerSchema,
    type GameLinkSchema
} from '@rondo/contracts';
import {
    type GameViewInterface,
    formatSessionLabel,
    teamName,
    GameRecordService,
    TelegramAccountService,
    ActionFailedError,
    digestOf
} from '@rondo/core';
import { verifyInitData } from '@rondo/telegram';
import * as Config from 'effect/Config';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';

const decodeRequest = Schema.decodeUnknownEffect(BoardRequestSchema);

const boardOf = (view: GameViewInterface, me: PersonIdType, locale: `${LocaleEnum}`): typeof BoardViewSchema.Type => ({
    title: formatSessionLabel(locale, view.game),
    me,
    isAdmin: view.admins.has(me),
    teams: view.teams.map(({ ordinal, badge }, index) => ({ ordinal, badge, name: teamName(locale, badge, index) })),
    players: view.players,
    rules: view.rules,
    entries: view.entries
});

const query = (link: typeof GameLinkSchema.Type) => new URLSearchParams(link).toString();

const setting = (name: string) => Config.option(Config.String(name)).pipe(Effect.orElseSucceed(() => Option.none<string>()));

// A private chat opens the page itself
const boardPageOf = (sessionId: SessionIdType) =>
    setting('VERCEL_PROJECT_PRODUCTION_URL').pipe(
        Effect.map(found =>
            Option.match(found, {
                onNone: () => null,
                onSome: host => `https://${host}/game?${query({ g: toShortId(sessionId) })}`
            })
        )
    );

// A group can only link to the bot's main app, which exists once it is switched on in BotFather
const boardLinkOf = (sessionId: SessionIdType) =>
    setting('TELEGRAM_BOARD_LINK').pipe(
        Effect.map(found =>
            Option.match(found, {
                onNone: () => null,
                onSome: bot => `${bot}?${query({ startapp: toShortId(sessionId) })}`
            })
        )
    );

export class BoardService extends Context.Service<BoardService>()('@rondo/bot/BoardService', {
    make: Effect.gen(function* () {
        const gameRecordService = yield* GameRecordService;
        const telegramAccountService = yield* TelegramAccountService;

        // Opens the live board, takes what a phone collected, and tells it what everybody else did
        const answerBoard = Effect.fn('BoardService.answerBoard')(function* (raw: unknown) {
            const request = yield* decodeRequest(raw);
            const token = yield* Config.Redacted('TELEGRAM_BOT_TOKEN');
            const now = yield* DateTime.nowAsDate;
            const user = yield* verifyInitData(request.initData, token, now);
            const sessionId = fromShortId(request.gameId, SessionIdSchema);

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

        return { answerBoard, boardPageOf, boardLinkOf };
    })
}) {
    static readonly layer = Layer.effect(BoardService, BoardService.make);
}
