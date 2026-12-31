import { describe, it, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { parseTelethonExport } from '../../src/export/util/parse-telethon-export.util.ts';
const line = (value: object) => JSON.stringify(value);

describe('a Telethon export', () => {
    const users = [line([{ id: 7, first: 'Org', last: null, username: 'org', bot: false, deleted: false, member: true }])];

    it.effect('becomes messages, polls and votes', () =>
        Effect.gen(function* () {
            const { messages, snapshot } = yield* parseTelethonExport({
                users,
                messages: [
                    line({
                        _: 'Message',
                        id: 5,
                        date: '2025-05-06T08:00:00+00:00',
                        message: '🟢 Ivan hello @seven',
                        from_id: { _: 'PeerUser', user_id: 7 },
                        fwd_from: { _: 'MessageFwdHeader' },
                        reply_to: { reply_to_msg_id: 4 },
                        entities: [
                            { _: 'MessageEntityMentionName', offset: 3, length: 4, user_id: 8 },
                            { _: 'MessageEntityMention', offset: 14, length: 6 },
                            { _: 'MessageEntityBold', offset: 0, length: 2 }
                        ]
                    }),
                    line({ _: 'MessageService', id: 6, date: '2025-05-06T08:30:00+00:00', from_id: { _: 'PeerUser', user_id: 9 } }),
                    '{"_":"Message","id":7,"date":"2025-05-06T09:00:00+00:00","message":"","from_id":{"_":"PeerUser","user_id":7},"fwd_from":null,"reply_to":null,"entities":null,"media":{"_":"MessageMediaPoll","poll":{"_":"Poll","id":5300000000000000123,"question":{"_":"TextWithEntities","text":"Game?"},"answers":[{"text":{"text":"+"},"option":"MA=="},{"text":{"text":"-"},"option":"MQ=="}]}}}'
                ].join('\n'),
                votes: [
                    line({
                        msg: 7,
                        poll: '5300000000000000123',
                        votes: [
                            { peer: 7, options: ['30'], date: '2025-05-06T10:00:00+00:00' },
                            { peer: 8, options: ['31'], date: '2025-05-06T10:00:00+00:00' }
                        ]
                    })
                ]
            });
            expect(messages.map(({ id, kind }) => [id, kind])).toEqual([
                [5, 'message'],
                [6, 'service'],
                [7, 'message']
            ]);
            expect(messages[0]).toMatchObject({
                author: 'Org',
                authorId: 7,
                replyTo: 4,
                text: '🟢 Ivan hello @seven',
                mentions: [
                    { offset: 3, text: 'Ivan', userId: 8 },
                    { offset: 14, text: '@seven' }
                ]
            });
            expect(messages[0]?.forwardedFrom).toBeDefined();
            expect(messages[2]?.poll).toEqual({ question: 'Game?', answers: ['+', '-'], voters: [1, 1] });
            expect(snapshot.pollIdByMessage.get(7)).toBe('5300000000000000123');
            expect(snapshot.votes.map(({ userId, choice }) => [userId, choice])).toEqual([
                [7, 'yes'],
                [8, 'no']
            ]);
        })
    );
});
