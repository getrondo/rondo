import { expect, layer } from '@effect/vitest';
import { BadgeColourEnum, MembershipStatusEnum, SessionStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, auditLog, session, signup, team, teamColor, teamDraft, teamMember } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import {
    TelegramAccountService,
    TeamDraftService,
    TeamInputService,
    TeamPreferenceService,
    nextVariant,
    rebalanced,
    setColour,
    toggleLock,
    undo
} from '../../src/index.ts';
import { CoreTestLayer, teamsActionAsOwner } from '../../src/testing.ts';
import { confirmAsOwner } from '../@generic/util/confirm-as-owner.util.ts';
import { playedGame } from '../@generic/util/played-game.util.ts';

const pastGame = Effect.fn('test.pastGame')(function* (sessionId: typeof session.$inferSelect.id, localDate: string) {
    const db = yield* DbService;
    const [game] = yield* db.select().from(session).where(eq(session.id, sessionId));
    const [past] = yield* db
        .insert(session)
        .values({
            communityId: requiredId(game?.communityId),
            activityId: requiredId(game?.activityId),
            localDate,
            startsAt: DateTime.toDate(DateTime.makeUnsafe(`${localDate}T18:00:00Z`)),
            status: SessionStatusEnum.PLAYED
        })
        .returning({ id: session.id });

    return requiredId(past?.id);
});

layer(CoreTestLayer, { timeout: 60_000 })('team colours', it => {
    it.effect('starts a new draft from the stored teams, their colours and keepers, and places the rest with the fewest moves', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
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
                    .values(members.map(personId => ({ teamId: requiredId(row?.id), sessionId, personId, isGk: personId === people[5] })));
            }

            const { row } = yield* teamDraftService.open(communityId, sessionId, null);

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
                const teamPreferenceService = yield* TeamPreferenceService;
                const teamDraftService = yield* TeamDraftService;
                const teamInputService = yield* TeamInputService;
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
                            teamId: requiredId(teams[index % 2]?.id),
                            sessionId: past,
                            personId
                        }))
                    );
                }

                const fixed = requiredId(people[2]);
                yield* teamPreferenceService.setHomeColour({
                    communityId,
                    personId: fixed,
                    colour: BadgeColourEnum.BLUE,
                    actorPersonId: null
                });
                yield* teamPreferenceService.setHomeColour({
                    communityId,
                    personId: fixed,
                    colour: BadgeColourEnum.GREEN,
                    actorPersonId: null
                });
                const { row, inputs } = yield* teamDraftService.open(communityId, sessionId, null);
                const teamOf = (personId: typeof teamMember.$inferSelect.personId | undefined) =>
                    row.state.teams.findIndex(members => members.includes(requiredId(personId)));
                const late = yield* telegramAccountService.syncMember(
                    communityId,
                    { id: 90_599n, firstName: 'Late' },
                    MembershipStatusEnum.ACTIVE
                );
                yield* db.insert(signup).values({ sessionId, personId: late, status: SignupStatusEnum.IN });
                yield* teamPreferenceService.setHomeColour({
                    communityId,
                    personId: late,
                    colour: BadgeColourEnum.GREEN,
                    actorPersonId: null
                });
                const reopened = yield* teamDraftService.open(communityId, sessionId, null);
                const placed = rebalanced(reopened.inputs, reopened.row.state);
                yield* teamPreferenceService.setHomeColour({
                    communityId,
                    personId: fixed,
                    colour: BadgeColourEnum.RED,
                    actorPersonId: null
                });
                const refixed = yield* teamInputService.load(communityId, sessionId);
                const colourIn = (state: typeof row.state, personId: typeof teamMember.$inferSelect.personId) =>
                    state.colours[state.teams.findIndex(members => members.includes(personId))];
                const picked = nextVariant(refixed, setColour(row.state, 0, 'green'));
                const undone = nextVariant(refixed, undo(setColour(row.state, 0, 'green')));
                const locked = nextVariant(refixed, toggleLock(row.state, requiredId(people[0])));
                yield* teamPreferenceService.setHomeColour({ communityId, personId: fixed, colour: null, actorPersonId: null });
                const automatic = yield* teamInputService.load(communityId, sessionId);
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
                expect(locked.teams.findIndex(members => members.includes(requiredId(people[0])))).toBe(teamOf(people[0]));
                expect(automatic.affinities.get(fixed)).toMatchObject({ home: 'red', fixed: null });
                expect(audit?.diff).toBeNull();
            })
    );

    it.effect('solves and posts the assistant teams in the usual colours of their count', () =>
        recordTelegram(function* () {
            const teamPreferenceService = yield* TeamPreferenceService;
            const teamDraftService = yield* TeamDraftService;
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
                    yield* db
                        .insert(teamMember)
                        .values({ teamId: requiredId(worn?.id), sessionId: past, personId: requiredId(people[position]) });
                }
            }

            const fixed = requiredId(people[9]);
            yield* teamPreferenceService.setHomeColour({
                communityId,
                personId: fixed,
                colour: BadgeColourEnum.YELLOW,
                actorPersonId: null
            });
            const { row } = yield* teamDraftService.open(communityId, sessionId, null);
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
            const teamDraftService = yield* TeamDraftService;
            const db = yield* DbService;
            const { communityId, sessionId } = yield* playedGame('draft-colours', 18, 86_000);
            const { row } = yield* teamDraftService.open(communityId, sessionId, null);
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
            const loaded = yield* teamDraftService.load(sessionId);

            expect(Option.getOrNull(loaded)?.state.colours).toEqual(['blue', 'red', 'green']);
        })
    );
});
