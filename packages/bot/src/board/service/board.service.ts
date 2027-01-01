import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    SessionIdSchema,
    BoardRequestSchema,
    type PersonIdType,
    type SessionIdType,
    type BoardViewSchema,
    type BoardAnswerSchema,
    type GameLinkSchema,
    type LocaleEnum
} from '@rondo/contracts';
import {
    toShortId,
    formatSessionLabel,
    teamName,
    GameRecordService,
    TelegramAccountService,
    ActionFailedError,
    digestOf,
    type GameViewInterface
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

const decodeRequest = Schema.decodeUnknownEffect(BoardRequestSchema);

const boardOf = (view: GameViewInterface, me: PersonIdType, locale: LocaleEnum): typeof BoardViewSchema.Type => ({
    locale,
    title: formatSessionLabel(locale, view.game),
    me,
    isAdmin: view.admins.has(me),
    teams: view.teams.map(({ ordinal, badge }, index) => ({ ordinal, badge, name: teamName(locale, badge, index) })),
    players: view.players,
    rules: view.rules,
    entries: view.entries
});

// Released phones reject unknown kinds and ignore snapshots shorter than the one they already hold
const legacyEntries = ({ entries, record }: GameViewInterface): GameViewInterface['entries'] => {
    const settled = new Set(record.matches.filter(match => !isDefined(match.score)).map(match => match.id));
    return entries.map(entry => {
        if (entry.body.kind !== 'outcome') {
            return entry;
        }
        const { matchId } = entry.body;
        return settled.has(matchId)
            ? { ...entry, isAdmin: true, body: { kind: 'remove', targetId: matchId } }
            : { ...entry, body: { kind: 'decline', entryId: entry.id } };
    });
};

const query = (link: typeof GameLinkSchema.Type) => new URLSearchParams(link).toString();

const setting = (name: string) => Config.option(Config.String(name)).pipe(Effect.orElseSucceed(() => Option.none<string>()));

// A private chat opens the page itself
const boardPageOf = (sessionId: SessionIdType, locale: LocaleEnum) =>
    setting('VERCEL_PROJECT_PRODUCTION_URL').pipe(
        Effect.map(found =>
            Option.match(found, {
                onNone: () => null,
                onSome: host => `https://${host}/game?${query({ g: toShortId(sessionId), locale })}`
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
            const locale = yield* telegramAccountService.localeOf(user.tgUserId, user.languageCode);
            const board = boardOf(view, me, locale);
            const compatible = request.supportsOutcomes === true ? board : { ...board, entries: legacyEntries(view) };
            const mark = digestOf(compatible);
            const answer: typeof BoardAnswerSchema.Type = { mark, board: mark === request.mark ? null : compatible };

            return { sessionId, answer, isChanged: isNotEmptyArray(entries) };
        });

        return { answerBoard, boardPageOf };
    })
}) {
    static readonly layer = Layer.effect(BoardService, BoardService.make);
}
