import { PollChoiceEnum } from '@rondo/contracts';
import { addMillis } from '@rondo/core';
import { DbService, community, session, telegramPoll, importedPoll, ImportedPollKindEnum } from '@rondo/db';
import { and, eq, desc, inArray } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { seasonFixture } from '../constant/season-fixture.constant.ts';

import { conversation } from './conversation.util.ts';

import type { TelegramRecorderInterface } from '@rondo/telegram/testing';

export const offerSeason = Effect.fn('test.offerSeason')(function* (
    recorder: TelegramRecorderInterface,
    adminId: number,
    options: { readonly imported?: boolean; readonly mondayLead?: number; readonly fridayLead?: number } = {}
) {
    const db = yield* DbService;
    const { communityId, north, park } = yield* seasonFixture.seedSeason(`offer-${adminId}`, { groupChatId: -adminId, adminId });
    const admin = conversation(recorder, adminId);
    yield* db
        .update(community)
        .set({ liveSince: DateTime.toDate(DateTime.makeUnsafe('2026-09-01T00:00:00Z')) })
        .where(eq(community.id, communityId));
    const games = yield* db
        .select()
        .from(session)
        .where(and(eq(session.communityId, communityId), inArray(session.venueId, [north, park])))
        .orderBy(desc(session.startsAt))
        .limit(6);
    for (const [index, game] of games.entries()) {
        const pollId = `poll-${game.id}`;
        const messageId = index + 10;
        const hours = game.venueId === park ? (options.mondayLead ?? 33) : (options.fridayLead ?? 33);
        const postedAt = addMillis(game.startsAt, -hours * 3_600_000);
        if (options.imported === true || index >= 4) {
            yield* db.insert(importedPoll).values({
                communityId,
                sessionId: game.id,
                pollId,
                messageId,
                postedAt,
                kind: ImportedPollKindEnum.PARTICIPATION,
                answers: 2
            });
        } else {
            yield* db.insert(telegramPoll).values({
                pollId,
                chatId: BigInt(-adminId),
                messageId,
                sessionId: game.id,
                options: [PollChoiceEnum.IN, PollChoiceEnum.OUT],
                createdAt: postedAt,
                closedAt: game.startsAt
            });
        }
    }
    const offers = () =>
        recorder.calls.filter(
            call => call.payload.chat_id === adminId && call.method === 'sendMessage' && String(call.payload.text).includes('Звична гра.')
        );
    const polls = () => recorder.calls.filter(call => call.method === 'sendPoll' && call.payload.chat_id === -adminId);
    return { admin, communityId, north, park, offers, polls };
});
