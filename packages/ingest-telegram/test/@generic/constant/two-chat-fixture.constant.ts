import { isDefined } from '@rnw-community/shared';
import { VoteChoiceEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, community, session, lineupEntry } from '@rondo/db';
import { eq, asc } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { ApprovalService } from '../../../src/approval/service/approval.service.ts';
import { parseApprovals } from '../../../src/approval/util/parse-approvals.util.ts';
import { ImportService } from '../../../src/import/service/import.service.ts';
import { message } from '../util/message.util.ts';

import { testConfig } from './test-config.constant.ts';

import type { SecondInterface } from '../interface/second.interface.ts';
import type { TelegramMessageType, TelegramSnapshotInterface } from '@rondo/core';

const ids = { org: 41, striker: 42, other: 43, late: 44, bot: 45 };

const secondChat = -1009;

const mondays = ['2025-05-05', '2025-05-12', '2025-05-19', '2025-05-26'];

const wednesdays = ['2025-05-07', '2025-05-14', '2025-05-21'];

const decidedAt = DateTime.toDate(DateTime.makeUnsafe('2026-11-24T00:00:00Z'));

const pollOn = (id: number, date: string) =>
    message(id, `${date}T08:00:00Z`, {
        text: undefined,
        authorId: ids.org,
        poll: { question: 'Сегодня, 19.00 North', answers: ['+', '-'] }
    });

const squadOn = (id: number, date: string, names: string) =>
    message(id, `${date}T12:00:00Z`, { text: `Составы на сегодня:\n🟢Я, Гонзо\n🔵${names}`, authorId: ids.org });

const postsOn = (dates: readonly string[], names: string): TelegramMessageType[] =>
    dates.flatMap((date, index) => [pollOn(index * 10 + 1, date), squadOn(index * 10 + 2, date, names)]);

const userOf = (id: number) => ({ id, first: `U${id}`, last: '', username: null, bot: id === ids.bot, deleted: false, member: true });

const snapshotOf = (
    prefix: string,
    pollIds: ReadonlyMap<number, string>,
    votersOf: (index: number) => readonly number[]
): TelegramSnapshotInterface => ({
    users: new Map(Object.values(ids).map(id => [id, userOf(id)])),
    pollIdByMessage: pollIds,
    votes: [...pollIds.values()]
        .filter(pollId => pollId.startsWith(prefix))
        .flatMap((pollId, index) =>
            votersOf(index).map(userId => ({
                pollId,
                userId,
                choice: VoteChoiceEnum.YES,
                votedAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-01T09:00:00Z'))
            }))
        )
});

const pollIdsOf = (prefix: string, dates: readonly string[]) => new Map(dates.map((_, index) => [index * 10 + 1, `${prefix}-${index}`]));

const load = Effect.fn('test.load')(function* (
    slug: string,
    second?: SecondInterface,
    {
        main = postsOn(mondays, 'Олег, Семён'),
        botPolls = new Map<number, string>()
    }: { readonly main?: readonly TelegramMessageType[]; readonly botPolls?: ReadonlyMap<number, string> } = {}
) {
    const importService = yield* ImportService;
    const db = yield* DbService;
    const config = {
        ...testConfig,
        slug,
        ...(isDefined(second) ? { otherChats: [{ chatId: second.chatId ?? secondChat, exportDir: 'second', matchPatterns: ['cup'] }] } : {})
    };
    const mainPollIds = new Map(
        main.filter(({ poll }) => isDefined(poll)).map(({ id }) => [id, botPolls.get(id) ?? `${slug}-m-${(id - 1) / 10}`])
    );
    const stats = yield* importService.importMessages({
        config,
        messages: main.map(post => ({ ...post })),
        fileSha256: 'sha',
        snapshot: Option.fromNullishOr(
            snapshotOf(`${slug}-m`, mainPollIds, index => (index % 2 === 0 ? [ids.org, ids.striker] : [ids.striker]))
        ),
        allowRemoval: true,
        otherChats: isDefined(second)
            ? [
                  {
                      messages: second.messages.map(post => ({ ...post })),
                      snapshot: Option.fromNullishOr(
                          snapshotOf(`${slug}-s`, second.pollIds, second.votersOf ?? (() => [ids.org, ids.late]))
                      )
                  }
              ]
            : []
    });
    const [home] = yield* db.select().from(community).where(eq(community.slug, slug));
    const communityId = requiredId(home?.id);
    const inCommunity = eq(session.communityId, communityId);
    const inOrder = [asc(session.localDate), asc(lineupEntry.teamOrdinal), asc(lineupEntry.position)];
    const entries = yield* db
        .select({
            date: session.localDate,
            sessionId: session.id,
            chatId: lineupEntry.chatId,
            messageId: lineupEntry.messageId,
            raw: lineupEntry.raw,
            personId: lineupEntry.personId,
            resolvedBy: lineupEntry.resolvedBy,
            isGuest: lineupEntry.isGuest
        })
        .from(lineupEntry)
        .innerJoin(session, eq(session.id, lineupEntry.sessionId))
        .where(inCommunity)
        .orderBy(...inOrder);
    const games = yield* db.select().from(session).where(inCommunity).orderBy(asc(session.localDate));

    return { communityId, stats, entries, games };
});

const wednesdayPosts = (slug: string, names = 'Олег, Марк'): SecondInterface => ({
    messages: postsOn(wednesdays, names),
    pollIds: pollIdsOf(`${slug}-s`, wednesdays)
});

const withMention = (second: SecondInterface): SecondInterface => ({
    ...second,
    messages: second.messages.map(post => {
        const before = `${post.text}, `;
        const mentions = [{ offset: before.length, text: 'U42', userId: ids.striker }];

        return post.id === 2 ? Object.assign(post, { text: `${before}U42`, mentions }) : post;
    })
});

const gonzoOn = (entries: Effect.Success<ReturnType<typeof load>>['entries']) =>
    entries.filter(({ raw }) => raw === 'Гонзо').map(({ date, personId, resolvedBy }) => [date, resolvedBy, personId] as const);

const approve = Effect.fn('test.approve')(function* (slug: string, dates: readonly string[], id = ids.striker) {
    const approvalService = yield* ApprovalService;

    const lines = dates.map(date => `Гонзо|${id}|${mondays.indexOf(date) * 10 + 2}|${date}`);
    const rows = yield* parseApprovals(lines.join('\n'), testConfig);
    yield* approvalService.loadApprovals({ slug, rows, decidedAt });

    return rows;
});

export const twoChatFixture = {
    ids,
    secondChat,
    mondays,
    wednesdays,
    decidedAt,
    pollOn,
    squadOn,
    postsOn,
    pollIdsOf,
    load,
    wednesdayPosts,
    withMention,
    gonzoOn,
    approve
};
