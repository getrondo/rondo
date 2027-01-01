import { expect, layer } from '@effect/vitest';
import { type SessionIdType, type PersonIdType, MembershipStatusEnum, SignupRoleEnum, SignupStatusEnum } from '@rondo/contracts';
import {
    DbService,
    lineupEntry,
    session,
    signup,
    team,
    teamDraft,
    telegramAccount,
    telegramAuthor,
    telegramPoll,
    EntryResolutionEnum
} from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';

import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { SignupService } from '../../src/signup/service/signup.service.ts';
import { TeamDraftService } from '../../src/team/service/team-draft.service.ts';
import { TeamInputService } from '../../src/team/service/team-input.service.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { playedGame } from '../@generic/util/played-game.util.ts';

const recentAccount = new Date('2026-12-01T00:00:00Z');
const lastSeen = new Date('2026-11-01T00:00:00Z');
const firstSeen = new Date('2026-10-01T00:00:00Z');

// A squad imported from a chat: two teams, players alternating between them
const importSquad = Effect.fn('test.importSquad')(function* (sessionId: SessionIdType, players: readonly PersonIdType[]) {
    const db = yield* DbService;
    yield* db.insert(team).values([1, 2].map(ordinal => ({ sessionId, ordinal })));
    yield* db.insert(lineupEntry).values(
        players.map((personId, index) => ({
            sessionId,
            messageId: 1,
            teamOrdinal: (index % 2) + 1,
            position: index + 1,
            personId,
            resolvedBy: EntryResolutionEnum.MANUAL
        }))
    );
});

layer(CoreTestLayer, { timeout: 60_000 })('team roster', it => {
    it.effect('mentions the account seen in the community chat, else the only account, else nobody', () =>
        recordTelegram(function* () {
            const teamInputService = yield* TeamInputService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-mentions', 3, 88_000);
            yield* db.insert(telegramAccount).values([
                { tgUserId: 88_100n, personId: people[0], firstName: 'Second', lastSeenAt: recentAccount },
                { tgUserId: 88_101n, personId: people[1], firstName: 'Second', lastSeenAt: recentAccount }
            ]);
            yield* db.update(telegramAccount).set({ lastSeenAt: lastSeen }).where(eq(telegramAccount.tgUserId, 88_000n));
            yield* db.insert(telegramAuthor).values({
                communityId,
                displayName: 'Draft0',
                tgUserId: 88_000n,
                personId: people[0],
                firstSeenAt: firstSeen,
                lastSeenAt: lastSeen
            });
            const { members } = yield* teamInputService.load(communityId, sessionId);
            const accountOf = (personId: PersonIdType | undefined) =>
                members.find(member => member.personId === personId)?.tgUserId ?? null;

            expect(accountOf(people[0])).toBe(88_000n);
            expect(accountOf(people[1])).toBeNull();
            expect(accountOf(people[2])).toBe(88_002n);
        })
    );

    it.effect('rebuilds an unreadable draft once from stored teams and invalidates old taps', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
            const db = yield* DbService;
            const teamInputService = yield* TeamInputService;
            const { communityId, sessionId, people } = yield* playedGame('draft-repair', 8, 89_600);
            yield* importSquad(sessionId, people);
            yield* db.insert(teamDraft).values({ communityId, sessionId, state: { obsolete: 'private value' }, version: 12 });
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            const open = teamDraftService
                .open(communityId, sessionId, null)
                .pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            const refused = yield* Effect.flip(open);
            const [kept] = yield* db.select().from(teamDraft).where(eq(teamDraft.sessionId, sessionId));
            expect(refused).toMatchObject({ failure: { code: 'draft_unreadable', sessionId, version: 12 } });
            expect(kept).toMatchObject({ state: { obsolete: 'private value' }, version: 12 });

            const inputs = yield* teamInputService.load(communityId, sessionId);
            const row = yield* teamDraftService.create(inputs, null, 12);
            const again = yield* open;

            expect(row.state.teams.map(teamIds => teamIds.toSorted())).toEqual(
                [0, 1].map(side => people.filter((_id, index) => index % 2 === side).toSorted())
            );
            expect(row.version).toBe(13);
            expect(again.row).toEqual(row);
            expect(logs.flat()).toEqual(['team_draft_invalid', { sessionId }]);
        })
    );

    it.effect('starts the draft of an imported line-up from its entries', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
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
                    resolvedBy: EntryResolutionEnum.MANUAL
                }))
            );
            const { row } = yield* teamDraftService.open(communityId, sessionId, null);

            expect(row.state.teams.map(members => members.toSorted())).toEqual([people.slice(0, 4).toSorted(), people.slice(4).toSorted()]);
        })
    );

    it.effect('seeds squad members who never signed up and leaves out those whose sign-up is out', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-unsigned', 8, 89_800);
            const loose = yield* telegramAccountService.syncMember(
                communityId,
                { id: 89_810n, firstName: 'Loose' },
                MembershipStatusEnum.ACTIVE
            );
            const gone = yield* telegramAccountService.syncMember(
                communityId,
                { id: 89_811n, firstName: 'Gone' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(signup).values({ sessionId, personId: gone, status: SignupStatusEnum.OUT, role: SignupRoleEnum.FIELD });
            yield* importSquad(sessionId, [...people, loose, gone]);
            const { row } = yield* teamDraftService.open(communityId, sessionId, null);
            const placed = row.state.teams.flat();

            expect(placed).toContain(loose);
            expect(placed).not.toContain(gone);
            expect(placed).toHaveLength(9);
        })
    );

    it.effect('seeds a squad member without a sign-up only when the game never had a bot poll', () =>
        recordTelegram(function* () {
            const teamDraftService = yield* TeamDraftService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-unsigned-poll', 8, 89_950);
            const loose = yield* telegramAccountService.syncMember(
                communityId,
                { id: 89_960n, firstName: 'Loose' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db
                .insert(telegramPoll)
                .values({ pollId: 'poll-unsigned', chatId: -1n, messageId: 1, sessionId, options: ['in', 'out'] });
            yield* importSquad(sessionId, [...people, loose]);
            const { row } = yield* teamDraftService.open(communityId, sessionId, null);

            expect(row.state.teams.flat()).not.toContain(loose);
            expect(row.state.teams.flat()).toHaveLength(8);
        })
    );

    it.effect('lets a squad member without a sign-up bring a guest', () =>
        recordTelegram(function* () {
            const signupService = yield* SignupService;
            const telegramAccountService = yield* TelegramAccountService;

            const { communityId, sessionId, people } = yield* playedGame('draft-unsigned-host', 8, 89_970);
            const loose = yield* telegramAccountService.syncMember(
                communityId,
                { id: 89_980n, firstName: 'Loose' },
                MembershipStatusEnum.ACTIVE
            );
            yield* importSquad(sessionId, [...people, loose]);
            const added = yield* signupService.addGuests(
                { communityId, sessionId, actorPersonId: null },
                { hostPersonId: loose, count: 1, name: null }
            );

            expect(added).toHaveLength(1);
        })
    );

    it.effect('counts squad members without a sign-up in the seats', () =>
        recordTelegram(function* () {
            const signupService = yield* SignupService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, sessionId, people } = yield* playedGame('draft-unsigned-seats', 8, 90_100);
            const loose = yield* telegramAccountService.syncMember(
                communityId,
                { id: 90_190n, firstName: 'Loose' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.update(session).set({ capacityMin: 7, capacityMax: 7 }).where(eq(session.id, sessionId));
            yield* importSquad(sessionId, [...people, loose]);
            const [guest] = yield* signupService.addGuests(
                { communityId, sessionId, actorPersonId: null },
                { hostPersonId: null, count: 1, name: 'Friend' }
            );

            expect(guest?.status).toBe('waitlisted');
        })
    );
});
