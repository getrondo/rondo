import { expect, layer } from '@effect/vitest';
import {
    DbService,
    auditLog,
    lineupEntry,
    rating,
    ratingEvent,
    session,
    signup,
    team,
    teamColor,
    teamDraft,
    teamMember,
    telegramAccount,
    telegramAuthor,
    telegramPoll
} from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, asc, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';
import * as Option from 'effect/Option';

import { SquadService } from '../src/lineup/service/squad.service.ts';
import { TelegramAccountService } from '../src/person/service/telegram-account.service.ts';
import { SignupService } from '../src/signup/service/signup.service.ts';
import { playersOf, setColour, swapPlayers, toggleKeeper, toggleLock, undo } from '../src/teams/draft-state';
import { planLineup } from '../src/teams/lineup-plan';
import { publishLineup } from '../src/teams/publish-lineup';
import { changeDraft, loadDraft, nextVariant, openDraft, rebalanced } from '../src/teams/team-draft.service';
import { loadTeamInputs, membersOf } from '../src/teams/team-inputs';
import { recordResult } from '../src/teams/team-result';
import { setHomeColour, setTier } from '../src/teams/team.service';
import { CoreTestLayer } from '../src/testing.ts';
import { ownerApproval } from '../src/testing/constant/owner-approval.constant.ts';
import { linkGroup } from '../src/testing/util/link-group.util.ts';
import { seedGame } from '../src/testing/util/seed-game.util.ts';
import { teamsActionAsOwner } from '../src/testing/util/teams-action-as-owner.util.ts';

import { confirmAsOwner } from './@generic/util/confirm-as-owner.util.ts';

const playedGame = Effect.fn('test.playedGame')(function* (slug: string, count: number, base: number) {
    const telegramAccountService = yield* TelegramAccountService;
    const db = yield* DbService;
    const { communityId, sessionId } = yield* seedGame(slug);
    const people: string[] = [];

    for (let index = 0; index < count; index += 1) {
        const personId = yield* telegramAccountService.syncMember(
            communityId,
            { id: BigInt(base + index), firstName: `Draft${index}` },
            'active'
        );
        yield* db.insert(signup).values({ sessionId, personId, status: 'in', role: index < 2 ? 'gk' : 'field' });
        people.push(personId);
    }

    return { communityId, sessionId, people };
});

const pastGame = Effect.fn('test.pastGame')(function* (sessionId: string, localDate: string) {
    const db = yield* DbService;
    const [game] = yield* db.select().from(session).where(eq(session.id, sessionId));
    const [past] = yield* db
        .insert(session)
        .values({
            communityId: game?.communityId ?? '',
            activityId: game?.activityId ?? '',
            localDate,
            startsAt: new Date(`${localDate}T18:00:00Z`),
            status: 'played'
        })
        .returning({ id: session.id });

    return past?.id ?? '';
});

// A squad imported from a chat: two teams, players alternating between them
const importSquad = Effect.fn('test.importSquad')(function* (sessionId: string, players: readonly string[]) {
    const db = yield* DbService;
    yield* db.insert(team).values([1, 2].map(ordinal => ({ sessionId, ordinal })));
    yield* db.insert(lineupEntry).values(
        players.map((personId, index) => ({
            sessionId,
            messageId: 1,
            teamOrdinal: (index % 2) + 1,
            position: index + 1,
            personId,
            resolvedBy: 'manual' as const
        }))
    );
});

layer(CoreTestLayer, { timeout: 60_000 })('the shared team draft', it => {
    it.effect('opens one draft per game, applies a tap once, tells a double tap from another admin and undoes', () =>
        recordTelegram(function* () {
            const { communityId, sessionId } = yield* playedGame('draft-taps', 14, 81_000);
            const { row } = yield* openDraft(communityId, sessionId, null);
            const again = yield* openDraft(communityId, sessionId, null);
            const [first = '', second = ''] = [row.state.teams[0]?.[0], row.state.teams[1]?.[0]];
            const tap = { sessionId, version: row.version, key: '1:w', actorPersonId: null };
            const swapped = yield* changeDraft(tap, state => Effect.succeed(swapPlayers(state, first, second)));
            const doubled = yield* changeDraft(tap, state => Effect.succeed(swapPlayers(state, first, second)));
            const other = yield* changeDraft({ ...tap, key: '2:w' }, state => Effect.succeed(swapPlayers(state, first, second)));
            const undone = yield* changeDraft({ ...tap, version: swapped.row.version, key: '1:u' }, state => Effect.succeed(undo(state)));

            expect(row.state.teams.map(members => members.length)).toEqual([7, 7]);
            expect(row.state.variants).toHaveLength(3);
            expect(again.row.version).toBe(row.version);
            expect(swapped._tag).toBe('changed');
            expect(swapped.row.state.teams[0]).toContain(second);
            expect(doubled._tag).toBe('repeat');
            expect(other._tag).toBe('stale');
            expect(undone.row.state.teams).toEqual(row.state.teams);
        })
    );

    it.effect('drops a player who left, keeps a joiner aside and places him with the fewest moves', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-roster', 12, 82_000);
            const { row } = yield* openDraft(communityId, sessionId, null);
            yield* db
                .update(signup)
                .set({ status: 'out' })
                .where(and(eq(signup.sessionId, sessionId), eq(signup.personId, people[5] ?? '')));
            const late = yield* telegramAccountService.syncMember(communityId, { id: 82_100n, firstName: 'Late' }, 'active');
            yield* db.insert(signup).values({ sessionId, personId: late, status: 'in' });
            const reopened = yield* openDraft(communityId, sessionId, null);
            const placed = rebalanced(reopened.inputs, reopened.row.state);
            const moved = playersOf(row.state).filter(
                personId =>
                    personId !== people[5] &&
                    row.state.teams.findIndex(members => members.includes(personId)) !==
                        placed.teams.findIndex(members => members.includes(personId))
            );

            expect(reopened.row.state.pending).toEqual([late]);
            expect(reopened.row.state.joined).toEqual([late]);
            expect(reopened.row.state.left).toEqual([people[5]]);
            expect(playersOf(reopened.row.state)).not.toContain(people[5]);
            expect(placed.pending).toEqual([]);
            expect(placed.teams.flat()).toContain(late);
            expect(moved.length).toBeLessThanOrEqual(1);
        })
    );

    it.effect('stores the one-tap result per team, updates strength confidentially and lets the same evening correct it once', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-result', 10, 83_000);
            yield* setTier({ communityId, personId: people[3] ?? '', tier: 'strong', actorPersonId: null });
            yield* openDraft(communityId, sessionId, null);
            yield* linkGroup(communityId, { chatId: -830 });
            const input = {
                communityId,
                sessionId,
                locale: 'uk' as const,
                actorPersonId: null,
                approval: ownerApproval,
                privateChatId: null,
                fallback: Option.some({ chatId: -830n, topicId: null })
            };
            const plan = yield* planLineup(input);
            yield* publishLineup({
                ...input,
                version: plan.version,
                fingerprint: plan.fingerprint
            });
            const evening = new Date('2026-12-04T20:30:00Z');
            const ranks = yield* recordResult({ communityId, sessionId, winner: 1, actorPersonId: null, now: evening });
            const corrected = yield* recordResult({ communityId, sessionId, winner: 2, actorPersonId: null, now: evening });
            const twice = yield* recordResult({
                communityId,
                sessionId,
                winner: 1,
                actorPersonId: null,
                now: new Date('2026-12-05T08:00:00Z')
            }).pipe(Effect.flip);
            const stored = yield* db.select({ rank: team.rank }).from(team).where(eq(team.sessionId, sessionId)).orderBy(asc(team.ordinal));
            const learned = yield* db.select().from(rating).where(eq(rating.model, 'openskill_pl'));
            const events = yield* db.select().from(ratingEvent).where(eq(ratingEvent.sessionId, sessionId));
            const [audit] = yield* db
                .select({ diff: auditLog.diff })
                .from(auditLog)
                .where(and(eq(auditLog.entityId, sessionId), eq(auditLog.action, 'teams.result')));

            expect(ranks).toEqual({ ranks: [1, 2], isCorrection: false });
            expect(corrected).toEqual({ ranks: [2, 1], isCorrection: true });
            expect(stored.map(row => row.rank)).toEqual([2, 1]);
            expect(learned.filter(row => people.includes(row.personId)).map(row => row.games)).toEqual(Array.from({ length: 10 }, () => 1));
            expect(twice._tag).toBe('ActionFailedError');
            expect(learned.filter(row => people.includes(row.personId))).toHaveLength(10);
            expect(events).toHaveLength(10);
            expect(events.filter(event => event.muAfter > event.muBefore)).toHaveLength(5);
            expect(audit?.diff).toEqual({ winner: 1, isCorrection: false });
        })
    );

    it.effect('starts a new draft from the stored teams, their colours and keepers, and places the rest with the fewest moves', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-seeded', 9, 85_000);
            const [green] = yield* db.insert(teamColor).values({ communityId, name: 'green', emoji: '🟢' }).returning({ id: teamColor.id });
            const [yellow] = yield* db
                .insert(teamColor)
                .values({ communityId, name: 'yellow', emoji: '🟡' })
                .returning({ id: teamColor.id });
            const stored = [people.slice(0, 4), people.slice(4, 8)];

            for (const [index, members] of stored.entries()) {
                const [row] = yield* db
                    .insert(team)
                    .values({ sessionId, ordinal: index + 1, colorId: index === 0 ? green?.id : yellow?.id })
                    .returning({ id: team.id });
                yield* db
                    .insert(teamMember)
                    .values(members.map(personId => ({ teamId: row?.id ?? '', sessionId, personId, isGk: personId === people[5] })));
            }

            const { row } = yield* openDraft(communityId, sessionId, null);

            expect(row.state.colours).toEqual(['green', 'yellow']);
            expect(row.state.keepers).toEqual([people[5]]);
            expect(row.state.pending).toEqual([]);
            expect(row.state.teams[0]).toEqual(expect.arrayContaining(stored[0] ?? []));
            expect(row.state.teams[1]).toEqual(expect.arrayContaining(stored[1] ?? []));
            expect(row.state.teams.flat()).toContain(people[8]);
        })
    );

    it.effect(
        'learns home colours from earlier squads, wears the usual colours and lets the colour an admin fixed win, also for a newcomer',
        () =>
            recordTelegram(function* () {
                const telegramAccountService = yield* TelegramAccountService;
                const db = yield* DbService;
                const { communityId, sessionId, people } = yield* playedGame('draft-home-colours', 12, 90_500);
                const [game] = yield* db.select().from(session).where(eq(session.id, sessionId));
                const colours = yield* db
                    .insert(teamColor)
                    .values([
                        { communityId, name: 'red', emoji: '💷' },
                        { communityId, name: 'green', emoji: '💵' }
                    ])
                    .returning({ id: teamColor.id });
                // The squad of the game's own day is not history yet
                const squads = Array.from({ length: 9 }, (_, index) => ({
                    localDate: index === 8 ? (game?.localDate ?? '') : `2026-11-${String(10 + index)}`,
                    wearing: index === 8 ? colours.toReversed() : colours
                }));

                for (const { localDate, wearing } of squads) {
                    const past = yield* pastGame(sessionId, localDate);
                    const teams = yield* db
                        .insert(team)
                        .values(wearing.map(({ id }, index) => ({ sessionId: past, ordinal: index + 1, colorId: id })))
                        .returning({ id: team.id });
                    yield* db.insert(teamMember).values(
                        people.slice(0, 8).map((personId, index) => ({
                            teamId: teams[index % 2]?.id ?? '',
                            sessionId: past,
                            personId
                        }))
                    );
                }

                const fixed = people[2] ?? '';
                yield* setHomeColour({ communityId, personId: fixed, colour: 'blue', actorPersonId: null });
                yield* setHomeColour({ communityId, personId: fixed, colour: 'green', actorPersonId: null });
                const { row, inputs } = yield* openDraft(communityId, sessionId, null);
                const teamOf = (personId: string | undefined) => row.state.teams.findIndex(members => members.includes(personId ?? ''));
                const late = yield* telegramAccountService.syncMember(communityId, { id: 90_599n, firstName: 'Late' }, 'active');
                yield* db.insert(signup).values({ sessionId, personId: late, status: 'in' });
                yield* setHomeColour({ communityId, personId: late, colour: 'green', actorPersonId: null });
                const reopened = yield* openDraft(communityId, sessionId, null);
                const placed = rebalanced(reopened.inputs, reopened.row.state);
                yield* setHomeColour({ communityId, personId: fixed, colour: 'red', actorPersonId: null });
                const refixed = yield* loadTeamInputs(communityId, sessionId);
                const colourIn = (state: typeof row.state, personId: string) =>
                    state.colours[state.teams.findIndex(members => members.includes(personId))];
                const picked = nextVariant(refixed, setColour(row.state, 0, 'green'));
                const undone = nextVariant(refixed, undo(setColour(row.state, 0, 'green')));
                const locked = nextVariant(refixed, toggleLock(row.state, people[0] ?? ''));
                yield* setHomeColour({ communityId, personId: fixed, colour: null, actorPersonId: null });
                const automatic = yield* loadTeamInputs(communityId, sessionId);
                const [audit] = yield* db
                    .select({ diff: auditLog.diff })
                    .from(auditLog)
                    .where(and(eq(auditLog.entityId, fixed), eq(auditLog.action, 'player.home_colour')));

                expect(row.state.colours).toEqual(['red', 'green']);
                expect(people.slice(0, 9).map(personId => inputs.affinities.get(personId)?.home)).toEqual([
                    'red',
                    'green',
                    'green',
                    'green',
                    'red',
                    'green',
                    'red',
                    'green',
                    null
                ]);
                expect([0, 4, 6].map(index => teamOf(people[index]))).toEqual([0, 0, 0]);
                expect([1, 2, 3, 5, 7].map(index => teamOf(people[index]))).toEqual([1, 1, 1, 1, 1]);
                expect(placed.teams[1]).toContain(late);
                expect(picked.colours).toEqual(['green', 'red']);
                expect([picked, undone].map(state => colourIn(state, fixed))).toEqual(['red', 'red']);
                expect(locked.teams.findIndex(members => members.includes(people[0] ?? ''))).toBe(teamOf(people[0]));
                expect(automatic.affinities.get(fixed)).toMatchObject({ home: 'red', fixed: null });
                expect(audit?.diff).toBeNull();
            })
    );

    it.effect('solves and posts the assistant teams in the usual colours of their count', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-assistant-colours', 18, 90_700);

            for (const [index, names] of [
                ['red', 'blue', 'orange'],
                ['yellow', 'white']
            ].entries()) {
                const localDate = `2026-11-1${index}`;
                const past = yield* pastGame(sessionId, localDate);

                for (const [position, name] of names.entries()) {
                    const [colour] = yield* db.insert(teamColor).values({ communityId, name }).returning({ id: teamColor.id });
                    const [worn] = yield* db
                        .insert(team)
                        .values({ sessionId: past, ordinal: position + 1, colorId: colour?.id })
                        .returning({ id: team.id });
                    yield* db.insert(teamMember).values({ teamId: worn?.id ?? '', sessionId: past, personId: people[position] ?? '' });
                }
            }

            const fixed = people[9] ?? '';
            yield* setHomeColour({ communityId, personId: fixed, colour: 'yellow', actorPersonId: null });
            const { row } = yield* openDraft(communityId, sessionId, null);
            const action = yield* teamsActionAsOwner({ communityId, sessionId }, null, -907n);
            const done = yield* confirmAsOwner(communityId, action, -907n);
            const posted = yield* db
                .select({ name: teamColor.name, personId: teamMember.personId })
                .from(teamMember)
                .innerJoin(team, eq(team.id, teamMember.teamId))
                .innerJoin(teamColor, eq(teamColor.id, team.colorId))
                .where(eq(teamMember.sessionId, sessionId));

            expect(row.state.colours).toEqual(['red', 'blue', 'orange']);
            expect(done).toMatchObject({ _tag: 'done' });
            expect([...new Set(posted.map(({ name }) => name))].toSorted()).toEqual(['white', 'yellow']);
            expect(posted.find(({ personId }) => personId === fixed)?.name).toBe('yellow');
        })
    );

    it.effect('gives every team a colour of its own even when the stored draft has fewer colours than teams', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId, sessionId } = yield* playedGame('draft-colours', 18, 86_000);
            const { row } = yield* openDraft(communityId, sessionId, null);
            yield* db
                .update(teamDraft)
                .set({
                    state: {
                        ...row.state,
                        teams: [row.state.teams.flat().slice(0, 6), row.state.teams.flat().slice(6, 12), row.state.teams.flat().slice(12)],
                        colours: ['blue']
                    }
                })
                .where(eq(teamDraft.sessionId, sessionId));
            const loaded = yield* loadDraft(sessionId);

            expect(Option.getOrNull(loaded)?.state.colours).toEqual(['blue', 'red', 'green']);
        })
    );

    it.effect(
        'rates the posted members, reverts the result even when the teams were stored again, and lets a tier replace a learned rating',
        () =>
            recordTelegram(function* () {
                const db = yield* DbService;
                const { communityId, sessionId, people } = yield* playedGame('draft-rated', 10, 87_000);
                yield* openDraft(communityId, sessionId, null);
                yield* linkGroup(communityId, { chatId: -870 });
                const input = {
                    communityId,
                    sessionId,
                    locale: 'uk' as const,
                    actorPersonId: null,
                    approval: ownerApproval,
                    privateChatId: null,
                    fallback: Option.some({ chatId: -870n, topicId: null })
                };
                const plan = yield* planLineup(input);
                yield* publishLineup({ ...input, version: plan.version, fingerprint: plan.fingerprint });
                const [game] = yield* db.select({ activityId: session.activityId }).from(session).where(eq(session.id, sessionId));
                const absent = people[9] ?? '';
                yield* db
                    .insert(rating)
                    .values({ personId: absent, activityId: game?.activityId ?? '', model: 'openskill_pl', mu: 40, sigma: 2, games: 30 });
                const evening = new Date('2026-12-04T20:30:00Z');
                yield* recordResult({ communityId, sessionId, winner: 1, actorPersonId: null, now: evening });
                const [event] = yield* db
                    .select()
                    .from(ratingEvent)
                    .where(and(eq(ratingEvent.sessionId, sessionId), eq(ratingEvent.personId, absent)));
                yield* db.update(team).set({ rank: null }).where(eq(team.sessionId, sessionId));
                const again = yield* recordResult({ communityId, sessionId, winner: 1, actorPersonId: null, now: evening });
                const events = yield* db.select().from(ratingEvent).where(eq(ratingEvent.sessionId, sessionId));
                const [games] = yield* db
                    .select({ games: rating.games })
                    .from(rating)
                    .where(and(eq(rating.personId, absent), eq(rating.model, 'openskill_pl')));
                yield* setTier({ communityId, personId: absent, tier: 'new', actorPersonId: null });
                const learned = yield* db
                    .select()
                    .from(rating)
                    .where(and(eq(rating.personId, absent), eq(rating.model, 'openskill_pl')));

                expect(event?.muBefore).toBe(40);
                expect(again.isCorrection).toBe(true);
                expect(events).toHaveLength(10);
                expect(games?.games).toBe(31);
                expect(learned).toEqual([]);
            })
    );

    it.effect('mentions the account seen in the community chat, else the only account, else nobody', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-mentions', 3, 88_000);
            const [game] = yield* db.select({ activityId: session.activityId }).from(session).where(eq(session.id, sessionId));
            yield* db.insert(telegramAccount).values([
                { tgUserId: 88_100n, personId: people[0], firstName: 'Second', lastSeenAt: new Date('2026-12-01T00:00:00Z') },
                { tgUserId: 88_101n, personId: people[1], firstName: 'Second', lastSeenAt: new Date('2026-12-01T00:00:00Z') }
            ]);
            yield* db
                .update(telegramAccount)
                .set({ lastSeenAt: new Date('2026-11-01T00:00:00Z') })
                .where(eq(telegramAccount.tgUserId, 88_000n));
            yield* db.insert(telegramAuthor).values({
                communityId,
                displayName: 'Draft0',
                tgUserId: 88_000n,
                personId: people[0],
                firstSeenAt: new Date('2026-10-01T00:00:00Z'),
                lastSeenAt: new Date('2026-11-01T00:00:00Z')
            });
            const { members } = yield* membersOf(sessionId, game?.activityId ?? '');
            const accountOf = (personId: string | undefined) => members.find(member => member.personId === personId)?.tgUserId ?? null;

            expect(accountOf(people[0])).toBe(88_000n);
            expect(accountOf(people[1])).toBeNull();
            expect(accountOf(people[2])).toBe(88_002n);
        })
    );

    it.effect('records the result of an imported line-up from its entries and offers none without a squad', () =>
        recordTelegram(function* () {
            const squadService = yield* SquadService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-imported', 4, 89_000);
            yield* db.insert(team).values([1, 2].map(ordinal => ({ sessionId, ordinal })));
            const empty = yield* squadService.storedTeams(sessionId);
            yield* db.insert(lineupEntry).values([
                ...people.map((personId, index) => ({
                    sessionId,
                    messageId: 1,
                    teamOrdinal: (index % 2) + 1,
                    position: index + 1,
                    personId,
                    resolvedBy: 'manual' as const
                })),
                {
                    sessionId,
                    messageId: 1,
                    teamOrdinal: 1,
                    position: 9,
                    guestOfPersonId: people[0],
                    isGuest: true,
                    resolvedBy: 'manual' as const
                }
            ]);
            const shown = yield* squadService.storedTeams(sessionId);
            yield* recordResult({ communityId, sessionId, winner: 1, actorPersonId: null, now: new Date('2026-12-04T20:30:00Z') });
            const events = yield* db
                .select({ personId: ratingEvent.personId })
                .from(ratingEvent)
                .where(eq(ratingEvent.sessionId, sessionId));

            expect(empty).toEqual([]);
            expect(shown).toHaveLength(2);
            expect(events.map(event => event.personId).toSorted()).toEqual([...people].toSorted());
        })
    );

    it.effect('rebuilds an unreadable draft once from stored teams and invalidates old taps', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-repair', 8, 89_600);
            yield* importSquad(sessionId, people);
            yield* db.insert(teamDraft).values({ communityId, sessionId, state: { obsolete: 'private value' }, version: 12 });
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            const open = openDraft(communityId, sessionId, null).pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            const { row } = yield* open;
            const again = yield* open;

            expect(row.state.teams.map(teamIds => teamIds.toSorted())).toEqual(
                [0, 1].map(side => people.filter((_id, index) => index % 2 === side).toSorted())
            );
            expect(row.version).toBe(13);
            expect(again.row).toEqual(row);
            expect(logs.flat()).toEqual(['[teams] unreadable draft rebuilt']);
        })
    );

    it.effect('starts the draft of an imported line-up from its entries', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-from-import', 8, 89_500);
            yield* db.insert(team).values([1, 2].map(ordinal => ({ sessionId, ordinal })));
            yield* db.insert(lineupEntry).values(
                people.map((personId, index) => ({
                    sessionId,
                    messageId: 1,
                    teamOrdinal: index < 4 ? 1 : 2,
                    position: index + 1,
                    personId,
                    resolvedBy: 'manual' as const
                }))
            );
            const { row } = yield* openDraft(communityId, sessionId, null);

            expect(row.state.teams.map(members => members.toSorted())).toEqual([people.slice(0, 4).toSorted(), people.slice(4).toSorted()]);
        })
    );

    it.effect('seeds squad members who never signed up and leaves out those whose sign-up is out', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-unsigned', 8, 89_800);
            const loose = yield* telegramAccountService.syncMember(communityId, { id: 89_810n, firstName: 'Loose' }, 'active');
            const gone = yield* telegramAccountService.syncMember(communityId, { id: 89_811n, firstName: 'Gone' }, 'active');
            yield* db.insert(signup).values({ sessionId, personId: gone, status: 'out', role: 'field' });
            yield* importSquad(sessionId, [...people, loose, gone]);
            const { row } = yield* openDraft(communityId, sessionId, null);
            const placed = row.state.teams.flat();

            expect(placed).toContain(loose);
            expect(placed).not.toContain(gone);
            expect(placed).toHaveLength(9);
        })
    );

    it.effect('seeds a squad member without a sign-up only when the game never had a bot poll', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-unsigned-poll', 8, 89_950);
            const loose = yield* telegramAccountService.syncMember(communityId, { id: 89_960n, firstName: 'Loose' }, 'active');
            yield* db
                .insert(telegramPoll)
                .values({ pollId: 'poll-unsigned', chatId: -1n, messageId: 1, sessionId, options: ['in', 'out'] });
            yield* importSquad(sessionId, [...people, loose]);
            const { row } = yield* openDraft(communityId, sessionId, null);

            expect(row.state.teams.flat()).not.toContain(loose);
            expect(row.state.teams.flat()).toHaveLength(8);
        })
    );

    it.effect('lets a squad member without a sign-up bring a guest', () =>
        recordTelegram(function* () {
            const signupService = yield* SignupService;
            const telegramAccountService = yield* TelegramAccountService;

            const { communityId, sessionId, people } = yield* playedGame('draft-unsigned-host', 8, 89_970);
            const loose = yield* telegramAccountService.syncMember(communityId, { id: 89_980n, firstName: 'Loose' }, 'active');
            yield* importSquad(sessionId, [...people, loose]);
            const added = yield* signupService.addGuests(
                { communityId, sessionId, actorPersonId: null },
                { hostPersonId: loose, count: 1, name: null }
            );

            expect(added).toHaveLength(1);
        })
    );

    it.effect('adds a goalkeeper who voted after the draft was made to the keepers', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* playedGame('draft-late-keeper', 8, 89_990);
            yield* openDraft(communityId, sessionId, null);
            const keeper = yield* telegramAccountService.syncMember(communityId, { id: 89_999n, firstName: 'Late keeper' }, 'active');
            yield* db.insert(signup).values({ sessionId, personId: keeper, status: 'in', role: 'gk' });
            const { row } = yield* openDraft(communityId, sessionId, null);

            expect(row.state.keepers).toContain(keeper);
        })
    );

    it.effect('counts squad members without a sign-up in the seats', () =>
        recordTelegram(function* () {
            const signupService = yield* SignupService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-unsigned-seats', 8, 90_100);
            const loose = yield* telegramAccountService.syncMember(communityId, { id: 90_190n, firstName: 'Loose' }, 'active');
            yield* db.update(session).set({ capacityMin: 7, capacityMax: 7 }).where(eq(session.id, sessionId));
            yield* importSquad(sessionId, [...people, loose]);
            const [guest] = yield* signupService.addGuests(
                { communityId, sessionId, actorPersonId: null },
                { hostPersonId: null, count: 1, name: 'Friend' }
            );

            expect(guest?.status).toBe('waitlisted');
        })
    );

    it.effect('follows a vote to or from goalkeeper and keeps a keeper the admin set by hand', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-keeper-vote', 8, 90_200);
            const [former = '', , changed = ''] = people;
            const opened = yield* openDraft(communityId, sessionId, null);
            const role = (personId: string, value: 'gk' | 'field') =>
                db
                    .update(signup)
                    .set({ role: value })
                    .where(and(eq(signup.sessionId, sessionId), eq(signup.personId, personId)));
            yield* role(former, 'field');
            yield* role(changed, 'gk');
            const voted = yield* openDraft(communityId, sessionId, null);
            yield* changeDraft({ sessionId, version: voted.row.version, key: 'k', actorPersonId: null }, state =>
                Effect.succeed(toggleKeeper(state, changed))
            );
            const kept = yield* openDraft(communityId, sessionId, null);

            expect(opened.row.state.keepers).toContain(former);
            expect(voted.row.state.keepers).toContain(changed);
            expect(voted.row.state.keepers).not.toContain(former);
            expect(kept.row.state.keepers).not.toContain(changed);
        })
    );

    it.effect('records a result only after the kick-off, for a game that is on and for a team of its squad', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { communityId, sessionId } = yield* playedGame('draft-result-checks', 8, 89_700);
            const { row } = yield* openDraft(communityId, sessionId, null);
            yield* linkGroup(communityId, { chatId: -897 });
            const input = {
                communityId,
                sessionId,
                locale: 'uk' as const,
                actorPersonId: null,
                approval: ownerApproval,
                privateChatId: null,
                fallback: Option.some({ chatId: -897n, topicId: null })
            };
            const plan = yield* planLineup(input);
            yield* publishLineup({ ...input, version: row.version, fingerprint: plan.fingerprint });
            const early = yield* recordResult({
                communityId,
                sessionId,
                winner: 1,
                actorPersonId: null,
                now: new Date('2026-12-04T17:00:00Z')
            }).pipe(Effect.flip);
            const unknown = yield* recordResult({
                communityId,
                sessionId,
                winner: 5,
                actorPersonId: null,
                now: new Date('2026-12-04T20:30:00Z')
            }).pipe(Effect.flip);
            yield* db.update(session).set({ status: 'cancelled' }).where(eq(session.id, sessionId));
            const cancelled = yield* recordResult({
                communityId,
                sessionId,
                winner: 1,
                actorPersonId: null,
                now: new Date('2026-12-04T20:30:00Z')
            }).pipe(Effect.flip);

            expect(early).toMatchObject({ failure: { code: 'game_not_started' } });
            expect(unknown).toMatchObject({ failure: { code: 'team_not_found' } });
            expect(cancelled).toMatchObject({ failure: { code: 'game_over' } });
        })
    );
});
