import { randomUUID } from 'node:crypto';

import { isDefined } from '@rnw-community/shared';
import { SessionStatusEnum, type SessionIdType } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { SessionService, toShortId } from '@rondo/core';
import { DbService, gameEntry, session, team, teamMember } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { conversation } from './conversation.util.ts';
import { gameGroup } from './game-group.util.ts';
import { matchNight } from './match-night.util.ts';

import type { TelegramRecorderInterface } from '@rondo/telegram/testing';

export const memoryEvening = Effect.fn('test.memoryEvening')(function* (recorder: TelegramRecorderInterface, adminId: number) {
    const db = yield* DbService;
    const sessions = yield* SessionService;
    const groupChatId = -adminId * 10;
    const game = yield* matchNight(`memory-${adminId}`, { adminId, groupChatId, teams: 3 });
    const { communityId, sessionId, people } = game;
    const sides = yield* db.select().from(team).where(eq(team.sessionId, sessionId)).orderBy(team.ordinal);
    const admin = conversation(recorder, adminId);
    const preview = (id: SessionIdType = sessionId) => admin.press(`m:rp:${toShortId(id)}`);
    const another = (localDate: string) =>
        sessions.create({
            communityId,
            timezone: 'Europe/Vienna',
            localDate,
            localTime: '19:00',
            venueId: game.north,
            capacityMax: 22,
            actorPersonId: null,
            title: null
        });
    const history = Effect.fn('test.history')(function* (date?: string, goals: readonly number[] | null = [2, 3], count?: number) {
        const localDate = date ?? '2025-11-27';
        const id = yield* another(localDate);
        yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.id, id));
        for (const { ordinal, colorId } of sides.slice(0, count ?? 2)) {
            const [side] = yield* db.insert(team).values({ sessionId: id, ordinal, colorId, label: 'Secret name' }).returning();
            yield* db.insert(teamMember).values({ sessionId: id, teamId: requiredId(side?.id), personId: requiredId(people[ordinal - 1]) });
        }
        if (isDefined(goals)) {
            yield* db.insert(gameEntry).values({
                sessionId: id,
                personId: requiredId(people[0]),
                isAdmin: true,
                happenedAt: DateTime.toDate(DateTime.makeUnsafe(`${localDate}T19:00:00Z`)),
                body: { kind: 'score', matchId: randomUUID(), field: 1, teams: [1, 2], goals }
            });
        }
        return id;
    });

    return {
        ...game,
        admin,
        preview,
        history,
        another,
        player: conversation(recorder, adminId * 100),
        group: gameGroup(recorder, groupChatId)
    };
});
