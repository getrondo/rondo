import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';
import { foldRecord, standingsOf, type EntryType, type GameRecordInterface, type GameRulesType, type TeamRowInterface } from '@rondo/board';
import { EntryBodySchema, type BoardViewSchema } from '@rondo/contracts';
import { DbService, gameEntry, person } from '@rondo/db';
import { asc, eq, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { addMillis } from '../@generic/util/add-millis.util.ts';
import { AccessService } from '../community/service/access.service.ts';
import { SquadService } from '../lineup/service/squad.service.ts';
import { GamePostService } from '../post/service/game-post.service.ts';
import { SessionService } from '../session/service/session.service.ts';
import { SeatService } from '../signup/service/seat.service.ts';
import { absentFrom } from '../teams/team-result';

import { rulesOf } from './game-rules.repository';

import type { SessionViewInterface } from '../session/interface/session-view.interface.ts';

const earlyMs = 30 * 60_000;
const openMs = 30 * 24 * 60 * 60_000;
const mostEntries = 1000;

const decodeBody = Schema.decodeUnknownOption(EntryBodySchema);

type GamePlayer = (typeof BoardViewSchema.Type)['players'][number];

export interface GameView {
    readonly game: SessionViewInterface;
    readonly teams: readonly { readonly ordinal: number; readonly badge: string }[];
    readonly players: readonly GamePlayer[];
    readonly admins: ReadonlySet<string>;
    readonly rules: GameRulesType;
    readonly entries: readonly EntryType[];
    readonly record: GameRecordInterface;
    readonly standings: readonly TeamRowInterface[];
    // The result an admin recorded for the ratings. It is not changed by taps of players
    readonly official: number | null;
}

const officialOf = (teams: readonly { readonly ordinal: number; readonly rank: number | null }[]): number | null => {
    const winners = teams.filter(({ rank }) => rank === 1);

    if (isEmptyArray(winners)) {
        return null;
    }

    return winners.length === 1 ? (winners[0]?.ordinal ?? null) : 0;
};

const playersOf = Effect.fn('Core.playersOfGame')(function* (sessionId: string) {
    const seatService = yield* SeatService;
    const squadService = yield* SquadService;
    const db = yield* DbService;
    const gone = yield* absentFrom(sessionId);
    const squad = (yield* squadService.forSession(sessionId)).filter(({ personId }) => !gone.has(personId));
    const roster = (yield* seatService.roster(sessionId)).filter(({ status, personId }) => status === 'in' && !gone.has(personId));
    const missing = squad.filter(({ personId }) => !roster.some(entry => entry.personId === personId)).map(({ personId }) => personId);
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
                (left.team ?? 99) - (right.team ?? 99) || left.name.localeCompare(right.name) || left.personId.localeCompare(right.personId)
        );
});

export const loadGame = Effect.fn('Core.loadGameRecord')(function* (sessionId: string) {
    const squadService = yield* SquadService;
    const accessService = yield* AccessService;
    const sessionService = yield* SessionService;
    const db = yield* DbService;
    const found = yield* sessionService.get(sessionId);

    if (Option.isNone(found)) {
        return yield* ActionFailedError.make({ failure: { code: 'session_not_found' } });
    }

    const game = found.value;
    const stored = yield* squadService.storedTeams(sessionId);
    const rows = yield* db.select().from(gameEntry).where(eq(gameEntry.sessionId, sessionId)).orderBy(asc(gameEntry.sequence));
    const entries = rows.flatMap(({ id, personId, isAdmin, body }) =>
        Option.match(decodeBody(body), { onNone: () => [], onSome: (value): EntryType[] => [{ id, by: personId, isAdmin, body: value }] })
    );
    const admins = yield* accessService.adminPersonIds(game.communityId);
    const teams = stored.map(({ ordinal }) => ordinal);
    const record = foldRecord(entries, teams);
    const view: GameView = {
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

export const winnerOf = ({ official, record }: Pick<GameView, 'official' | 'record'>): number | null => official ?? record.winner;

export const requireRecorder = Effect.fn('Core.requireRecorder')(function* (view: GameView, personId: string | null) {
    return isDefined(personId) && (view.admins.has(personId) || view.players.some(player => player.personId === personId))
        ? personId
        : yield* ActionFailedError.make({ failure: { code: 'not_a_player' } });
});

const requireOpen = Effect.fn('Core.requireOpenRecord')(function* ({ game }: GameView, now: Date) {
    if (game.status === 'cancelled' || game.status === 'moved' || now > addMillis(game.startsAt, openMs)) {
        return yield* ActionFailedError.make({ failure: { code: 'record_closed' } });
    }

    return now < addMillis(game.startsAt, -earlyMs) ? yield* ActionFailedError.make({ failure: { code: 'game_not_started' } }) : null;
});

// A name or team that is not part of the game makes an entry useless, whoever sends it
const isAboutGame = (view: GameView, body: typeof EntryBodySchema.Type): boolean => {
    const isTeam = (ordinal: number) => view.teams.some(team => team.ordinal === ordinal);
    const isPlayer = (personId: string | null) => !isDefined(personId) || view.players.some(player => player.personId === personId);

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

export interface NewEntry {
    readonly id: string;
    readonly happenedAt: Date;
    readonly body: typeof EntryBodySchema.Type;
}

// The id is made where the tap happened, so an entry that arrives twice is stored once
export const addEntries = Effect.fn('Core.addEntries')(function* (input: {
    readonly sessionId: string;
    readonly personId: string | null;
    readonly entries: readonly NewEntry[];
    readonly now: Date;
}) {
    const sessionService = yield* SessionService;

    const found = yield* sessionService.get(input.sessionId);

    if (Option.isNone(found)) {
        return yield* ActionFailedError.make({ failure: { code: 'session_not_found' } });
    }

    const db = yield* DbService;
    return yield* db.withCommunityLock(
        { id: found.value.communityId },
        Effect.gen(function* () {
            const gamePostService = yield* GamePostService;

            const view = yield* loadGame(input.sessionId);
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

            return yield* loadGame(input.sessionId);
        })
    );
});
