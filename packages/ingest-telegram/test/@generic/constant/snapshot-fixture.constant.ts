import { requiredId } from '@rondo/contracts/testing';
import { aliasLink, DbService, community, lineupEntry, session, personAlias } from '@rondo/db';
import { sql, eq, asc, and, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { parseSnapshot } from '../../../src/export/util/parse-snapshot.util.ts';
import { ImportService } from '../../../src/import/service/import.service.ts';
import { message } from '../util/message.util.ts';

import { testConfig } from './test-config.constant.ts';

import type { CommunityIdType, PersonIdType } from '@rondo/contracts';
import type { TelegramMessageType } from '@rondo/core';

const linkColumns = {
    status: aliasLink.status,
    personId: aliasLink.personId,
    during: sql<string>`${aliasLink.during}::text`,
    method: aliasLink.method,
    decidedBy: aliasLink.decidedBy,
    decidedAt: aliasLink.decidedAt
};

const games = 12;

const base = 900_000;

const ids = { org: base, striker: base + 1, left: base + 2, bot: base + 3, gone: base + 4, other: base + 5 };

const dayOf = (index: number): string => String(index + 1).padStart(2, '0');

const pollMessage = (index: number): number => index * 10 + 1;

const messages: TelegramMessageType[] = Array.from({ length: games }, (_, index) => [
    message(pollMessage(index), `2025-05-${dayOf(index)}T08:00:00Z`, {
        text: undefined,
        authorId: ids.org,
        poll: { question: 'Сегодня, 19.00 North', answers: ['+', '-'] }
    }),
    ...(index === games - 1
        ? []
        : [
              message(pollMessage(index) + 1, `2025-05-${dayOf(index)}T12:00:00Z`, {
                  text: `Составы на сегодня, North:\n🟢Я, Гонзо${index === 0 ? ', Гонзо +1' : ''}, Зорро\n🔵${index % 2 === 0 ? 'Олег' : 'Семён'}${index === 1 || index === 2 ? ', Зорро' : ''}${index === 3 ? ', Пират, Пират, Друг Гонзо, новый' : ''}`,
                  authorId: ids.org
              })
          ])
]).flat();

const chat = [
    message(901, '2025-05-12T09:00:00Z', { text: '+2', author: 'Left', authorId: ids.left, replyTo: pollMessage(games - 1) }),
    message(902, '2025-05-12T09:01:00Z', { text: '+1', author: 'Left', authorId: ids.left })
];

const userOf = (id: number, extra: object = {}) => ({
    id,
    first: `U${id}`,
    last: '',
    username: id === ids.striker ? 'Striker' : null,
    usernames: [],
    bot: id === ids.bot,
    deleted: id === ids.gone,
    member: id === ids.striker || id === ids.org,
    ...extra
});

const pollId = (index: number): string => `${5_300_000_000_000_000_001n + BigInt(index)}`;

const snapshot = parseSnapshot({
    users: [
        JSON.stringify(Object.values(ids).map(id => userOf(id, id === ids.gone ? { first: '' } : {}))),
        JSON.stringify([userOf(ids.striker, { member: false })])
    ],
    messages: Array.from(
        { length: games },
        (_, index) =>
            `{"id":${pollMessage(index)},"poll": {"id": ${pollId(index)},"answers":[{"option":"30","text":"+"},{"option":"31","text":"-"}]}}\n`
    ).join(''),
    votes: [
        Array.from({ length: games }, (_, index) =>
            JSON.stringify({
                message: pollMessage(index),
                votes: [
                    { peer: { user: ids.striker }, options: ['30'], date: '2025-05-01T09:00:00+00:00' },
                    { peer: { user: ids.bot }, options: ['30'], date: '2025-05-01T09:00:00+00:00' },
                    { peer: { user: ids.gone }, options: [index === 0 ? '30' : '31'], date: '2025-05-01T09:00:00+00:00' },
                    { peer: { user: ids.other }, options: [index % 3 === 0 ? '30' : '31'], date: '2025-05-01T09:00:00+00:00' }
                ]
            })
        ).join('\n')
    ]
});

const pollIdIn = (slug: string, index: number): string => `${slug}-${pollId(index)}`;

const snapshotOf = (slug: string) =>
    snapshot.pipe(
        Effect.map(content => ({
            ...content,
            pollIdByMessage: new Map([...content.pollIdByMessage].map(([messageId, id]) => [messageId, `${slug}-${id}`] as const)),
            votes: content.votes.map(({ pollId: id, userId, choice, votedAt }) => ({ pollId: `${slug}-${id}`, userId, choice, votedAt }))
        }))
    );

const load = Effect.fn('test.load')(function* (
    slug: string,
    source: readonly TelegramMessageType[] = [...messages, ...chat],
    allowRemoval?: boolean
) {
    const importService = yield* ImportService;
    const db = yield* DbService;
    const config = { ...testConfig, slug };
    const content = yield* snapshotOf(slug);
    const stats = yield* importService.importMessages({
        config,
        messages: source,
        fileSha256: 'sha',
        snapshot: Option.fromNullishOr(content),
        allowRemoval: allowRemoval ?? true
    });
    const [row] = yield* db.select().from(community).where(eq(community.slug, slug));
    const communityId = requiredId(row?.id);
    const entries = yield* db
        .select({ entry: lineupEntry, localDate: session.localDate })
        .from(lineupEntry)
        .innerJoin(session, eq(session.id, lineupEntry.sessionId))
        .where(eq(session.communityId, communityId))
        .orderBy(asc(session.localDate), asc(lineupEntry.teamOrdinal), asc(lineupEntry.position));
    const aliases = yield* db.select().from(personAlias).where(eq(personAlias.communityId, communityId));

    return { communityId, stats, entries, aliases, alias: (norm: string) => aliases.find(alias => alias.aliasNorm === norm) };
});

const namedOn = Effect.fn('test.namedOn')(function* (communityId: CommunityIdType, date: string, personIds: readonly PersonIdType[]) {
    const db = yield* DbService;

    return yield* db
        .select({ raw: lineupEntry.raw, personId: lineupEntry.personId, resolvedBy: lineupEntry.resolvedBy })
        .from(lineupEntry)
        .innerJoin(session, eq(session.id, lineupEntry.sessionId))
        .where(and(eq(session.communityId, communityId), eq(session.localDate, date), inArray(lineupEntry.personId, [...personIds])));
});

const resolutions = (entries: readonly { readonly entry: typeof lineupEntry.$inferSelect }[]): (string | null)[] =>
    entries.map(({ entry }) => `${entry.raw}|${entry.resolvedBy}|${entry.teamOrdinal}|${entry.position}|${entry.personId}`);

export const snapshotFixture = {
    games,
    ids,
    pollMessage,
    messages,
    chat,
    pollIdIn,
    load,
    resolutions,
    linkColumns,
    dayOf,
    snapshotOf,
    namedOn
};
