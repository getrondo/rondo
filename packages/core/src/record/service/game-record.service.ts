import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';
import { foldRecord, standingsOf, type EntryType, type GameRulesType } from '@rondo/board';
import {
    EntryBodySchema,
    DrawRuleEnum,
    SessionStatusEnum,
    SignupStatusEnum,
    type EntryIdType,
    type SessionIdType,
    type PersonIdType,
    type BoardViewSchema
} from '@rondo/contracts';
import { DbService, gameRules, gameEntry, person } from '@rondo/db';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { AccessService } from '../../community/service/access.service.ts';
import { SquadService } from '../../lineup/service/squad.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { SeatService } from '../../signup/service/seat.service.ts';

import { ResultService } from './result.service.ts';

import type { GameViewInterface } from '../interface/game-view.interface.ts';

interface NewEntry {
    readonly id: EntryIdType;
    readonly happenedAt: Date;
    readonly body: typeof EntryBodySchema.Type;
}

const defaults = { minutes: 7, goalLimit: 2, drawRule: DrawRuleEnum.PLAYERS_DECIDE } as const satisfies Omit<GameRulesType, 'fieldCount'>;

const rulesIn = ({ minutes, goalLimit, drawRule, fieldCount }: typeof gameRules.$inferSelect): GameRulesType => ({
    minutes,
    goalLimit,
    drawRule,
    fieldCount
});

const earlyMs = 30 * 60_000;

const openMs = 30 * 24 * 60 * 60_000;

const mostEntries = 1000;

const decodeBody = Schema.decodeUnknownOption(EntryBodySchema);

type GamePlayer = (typeof BoardViewSchema.Type)['players'][number];

const officialOf = (teams: readonly { readonly ordinal: number; readonly rank: number | null }[]): number | null => {
    const winners = teams.filter(({ rank }) => rank === 1);

    if (isEmptyArray(winners)) {
        return null;
    }

    return winners.length === 1 ? (winners[0]?.ordinal ?? null) : 0;
};

// A name or team that is not part of the game makes an entry useless, whoever sends it
const isAboutGame = (view: GameViewInterface, body: typeof EntryBodySchema.Type): boolean => {
    const isTeam = (ordinal: number) => view.teams.some(team => team.ordinal === ordinal);
    const isPlayer = (personId: PersonIdType | null) => !isDefined(personId) || view.players.some(player => player.personId === personId);

    switch (body.kind) {
        case 'winner': {
            return body.team === 0 || isTeam(body.team);
        }
        case 'total': {
            return isPlayer(body.playerId);
        }
        case 'credit': {
            return isPlayer(body.scorerId) && isPlayer(body.assistId) && (!isDefined(body.assistId) || body.assistId !== body.scorerId);
        }
        case 'goal':
        case 'score': {
            return body.teams[0] !== body.teams[1] && body.teams.every(team => isTeam(team));
        }
        case 'leaves': {
            return isTeam(body.team);
        }
        case 'reopen':
        case 'decline':
        case 'remove': {
            return true;
        }
        default: {
            return body satisfies never;
        }
    }
};

export class GameRecordService extends Context.Service<GameRecordService>()('@rondo/core/GameRecordService', {
    make: Effect.gen(function* () {
        const seatService = yield* SeatService;
        const squadService = yield* SquadService;
        const db = yield* DbService;
        const accessService = yield* AccessService;
        const sessionService = yield* SessionService;
        const gamePostService = yield* GamePostService;
        const resultService = yield* ResultService;

        // Without rules of its own a game takes those last chosen for as many teams on as many pitches
        const rulesOf = Effect.fn('GameRecordService.rulesOf')(function* (
            game: Pick<GameViewInterface['game'], 'id' | 'communityId' | 'fieldsPlanned'>,
            teamCount: number
        ) {
            const [own] = yield* db.select().from(gameRules).where(eq(gameRules.sessionId, game.id));

            if (isDefined(own)) {
                return rulesIn(own);
            }

            const fieldCount = game.fieldsPlanned === 2 && teamCount > 3 ? 2 : 1;
            const [like] = yield* db
                .select()
                .from(gameRules)
                .where(
                    and(
                        eq(gameRules.communityId, game.communityId),
                        eq(gameRules.teamCount, teamCount),
                        eq(gameRules.fieldCount, fieldCount)
                    )
                )
                .orderBy(desc(gameRules.updatedAt))
                .limit(1);

            return isDefined(like) ? rulesIn(like) : { ...defaults, fieldCount };
        });

        const setRules = Effect.fn('GameRecordService.setRules')(function* (input: {
            readonly game: Pick<GameViewInterface['game'], 'id' | 'communityId'>;
            readonly teamCount: number;
            readonly rules: GameRulesType;
            readonly actorPersonId: PersonIdType | null;
        }) {
            const values = { ...input.rules, teamCount: input.teamCount, updatedBy: input.actorPersonId };

            yield* db
                .insert(gameRules)
                .values({ ...values, sessionId: input.game.id, communityId: input.game.communityId })
                .onConflictDoUpdate({ target: gameRules.sessionId, set: values });
        });

        const playersOf = Effect.fn('GameRecordService.playersOf')(function* (sessionId: SessionIdType) {
            const gone = yield* resultService.absentFrom(sessionId);
            const squad = (yield* squadService.forSession(sessionId)).filter(({ personId }) => !gone.has(personId));
            const roster = (yield* seatService.roster(sessionId)).filter(
                ({ status, personId }) => status === SignupStatusEnum.IN && !gone.has(personId)
            );
            const missing = squad
                .filter(({ personId }) => !roster.some(entry => entry.personId === personId))
                .map(({ personId }) => personId);
            const named = isNotEmptyArray(missing)
                ? yield* db.select({ personId: person.id, displayName: person.displayName }).from(person).where(inArray(person.id, missing))
                : [];

            return [...roster, ...named]
                .map(({ personId, displayName }): GamePlayer => ({
                    personId,
                    name: displayName,
                    team: squad.find(entry => entry.personId === personId)?.ordinal ?? null
                }))
                .toSorted(
                    (left, right) =>
                        (left.team ?? 99) - (right.team ?? 99) ||
                        left.name.localeCompare(right.name) ||
                        left.personId.localeCompare(right.personId)
                );
        });

        const load = Effect.fn('GameRecordService.load')(function* (sessionId: SessionIdType) {
            const found = yield* sessionService.get(sessionId);

            if (Option.isNone(found)) {
                return yield* ActionFailedError.make({ failure: { code: 'session_not_found' } });
            }

            const game = found.value;
            const stored = yield* squadService.storedTeams(sessionId);
            const rows = yield* db.select().from(gameEntry).where(eq(gameEntry.sessionId, sessionId)).orderBy(asc(gameEntry.sequence));
            const entries: EntryType[] = [];
            const skipped: EntryIdType[] = [];

            for (const { id, personId, isAdmin, body } of rows) {
                const decoded = decodeBody(body);
                if (Option.isNone(decoded)) {
                    skipped.push(id);
                } else {
                    entries.push({ id, by: personId, isAdmin, body: decoded.value });
                }
            }

            if (isNotEmptyArray(skipped)) {
                yield* Effect.logWarning('game_entry_invalid', { entryIds: skipped });
            }

            const admins = yield* accessService.adminPersonIds(game.communityId);
            const teams = stored.map(({ ordinal }) => ordinal);
            const record = foldRecord(entries, teams);
            const view: GameViewInterface = {
                game,
                teams: stored.map(({ ordinal, badge }) => ({ ordinal, badge })),
                players: yield* playersOf(sessionId),
                admins,
                rules: yield* rulesOf(game, teams.length),
                entries,
                record,
                standings: standingsOf(teams, record.matches),
                official: officialOf(stored)
            };

            return view;
        });

        const requireRecorder = Effect.fn('GameRecordService.requireRecorder')(function* (
            view: GameViewInterface,
            personId: PersonIdType | null
        ) {
            return isDefined(personId) && (view.admins.has(personId) || view.players.some(player => player.personId === personId))
                ? personId
                : yield* ActionFailedError.make({ failure: { code: 'not_a_player' } });
        });

        const requireOpen = Effect.fn('GameRecordService.requireOpen')(function* ({ game }: GameViewInterface, now: Date) {
            if (
                game.status === SessionStatusEnum.CANCELLED ||
                game.status === SessionStatusEnum.MOVED ||
                now > addMillis(game.startsAt, openMs)
            ) {
                return yield* ActionFailedError.make({ failure: { code: 'record_closed' } });
            }

            return now < addMillis(game.startsAt, -earlyMs)
                ? yield* ActionFailedError.make({ failure: { code: 'game_not_started' } })
                : null;
        });

        // The id is made where the tap happened, so an entry that arrives twice is stored once
        const addEntries = Effect.fn('GameRecordService.addEntries')(function* (input: {
            readonly sessionId: SessionIdType;
            readonly personId: PersonIdType | null;
            readonly entries: readonly NewEntry[];
            readonly now: Date;
        }) {
            const found = yield* sessionService.get(input.sessionId);

            if (Option.isNone(found)) {
                return yield* ActionFailedError.make({ failure: { code: 'session_not_found' } });
            }

            return yield* db.withCommunityLock(
                { id: found.value.communityId },
                Effect.gen(function* () {
                    const view = yield* load(input.sessionId);
                    const personId = yield* requireRecorder(view, input.personId);
                    yield* requireOpen(view, input.now);
                    const known = new Set(view.entries.map(({ id }) => id));
                    const accepted = input.entries.filter(({ id, body }) => !known.has(id) && isAboutGame(view, body));

                    // The phone keeps what is refused, and what is left out silently would be lost
                    if (isNotEmptyArray(accepted) && view.entries.length + accepted.length > mostEntries) {
                        return yield* ActionFailedError.make({ failure: { code: 'record_full' } });
                    }

                    if (isNotEmptyArray(accepted)) {
                        yield* db
                            .insert(gameEntry)
                            .values(
                                accepted.map(({ id, happenedAt, body }) => ({
                                    id,
                                    body,
                                    sessionId: input.sessionId,
                                    personId,
                                    isAdmin: view.admins.has(personId),
                                    happenedAt: happenedAt > input.now ? input.now : happenedAt
                                }))
                            )
                            .onConflictDoNothing();
                        yield* gamePostService.markStale(input.sessionId);
                    }

                    return yield* load(input.sessionId);
                })
            );
        });

        return { load, requireRecorder, addEntries, setRules };
    })
}) {
    static readonly layer = Layer.effect(GameRecordService, GameRecordService.make);
}
