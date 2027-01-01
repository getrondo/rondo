import * as NodeServices from '@effect/platform-node/NodeServices';
import { layer, expect } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { requiredId } from '@rondo/contracts/testing';
import { CoreTestLayer } from '@rondo/core/testing';
import { DbService, community, sourceRef } from '@rondo/db';
import { eq, and } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Layer from 'effect/Layer';
import * as Logger from 'effect/Logger';
import * as Option from 'effect/Option';
import * as Result from 'effect/Result';

import { OperatorFileService } from '../../src/@generic/service/operator-file.service.ts';
import { IngestionLayer } from '../../src/ingestion/layer/ingestion.layer.ts';
import { IngestionService } from '../../src/ingestion/service/ingestion.service.ts';
import { testConfig } from '../@generic/constant/test-config.constant.ts';

const chatId = -1009;

const pollLine = (id: number, date: string, { pollId, question }: { readonly pollId: string; readonly question: string }): string =>
    JSON.stringify({
        _: 'Message',
        id,
        date,
        from_id: { user_id: 41 },
        media: { poll: { id: pollId, question: { text: question }, answers: [{ text: { text: '+' }, option: 'MA==' }] } }
    });

const desktopPoll = (id: number, date: string, question: string) => ({
    id,
    type: 'message',
    date: date.slice(0, 19),
    date_unixtime: String(Date.parse(date) / 1000),
    from: 'Org',
    from_id: 'user41',
    poll: { question, answers: ['+', '-'].map(text => ({ text, voters: 0 })) }
});

const withDefaults = (other: { readonly chatId?: number; readonly exportDir?: string }) => ({
    chatId: 1,
    exportDir: 'a',
    matchPatterns: [],
    ...other
});

const makeExport = Effect.fn('test.makeExport')(function* (slug: string, second?: string, otherChat: object = {}) {
    const ingestionService = yield* IngestionService;

    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped();
    const write = (name: string, content: string) => fs.writeFileString(`${root}/${name}`, content);
    yield* fs.makeDirectory(`${root}/second`);
    yield* write(
        'config.json',
        JSON.stringify({ ...testConfig, slug, otherChats: [{ chatId, exportDir: 'second', matchPatterns: ['cup'], ...otherChat }] })
    );
    const question = 'Сегодня, 19.00 North';
    yield* write('result.json', JSON.stringify({ id: 77, messages: [desktopPoll(1, '2025-05-07T08:00:00Z', question)] }));
    yield* write('users.json', '[]');
    yield* write('messages.jsonl', JSON.stringify({ id: 1, poll: { id: 'main-poll', answers: [{ text: '+', option: '30' }] } }));
    yield* write('votes.jsonl', '');
    yield* write('second/users.json', '[]');

    if (isDefined(second)) {
        yield* write('second/messages.jsonl', second);
    }

    return {
        root,
        run: ingestionService.ingest({
            exportDir: root,
            configPath: `${root}/config.json`,
            allowRemoval: true,
            acknowledgeLive: false,
            reviewFile: Option.some(`${root}/review`)
        })
    };
});

layer(Layer.merge(IngestionLayer, OperatorFileService.layer).pipe(Layer.provideMerge(Layer.merge(NodeServices.layer, CoreTestLayer))), {
    timeout: 60_000
})('import from files', it => {
    it.effect('stops before it writes when a configured chat has no messages', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const missing = yield* makeExport('no-second-export');
            const empty = yield* makeExport('no-second-export', '\n');
            const errors = [yield* Effect.flip(missing.run), yield* Effect.flip(empty.run)];
            const stored = yield* db.select().from(community).where(eq(community.slug, 'no-second-export'));

            expect(errors.map(error => error._tag)).toEqual(['MissingChatExportError', 'MissingChatExportError']);
            expect(stored).toEqual([]);
        })
    );

    it.effect('names posts to review in a private file only and dates a forward by its own post', () =>
        Effect.gen(function* () {
            const db = yield* DbService;
            const fs = yield* FileSystem.FileSystem;
            const logged: string[] = [];
            const logger = Logger.make(({ message }) => logged.push(JSON.stringify(message)));
            const { root, run } = yield* makeExport(
                'review-file',
                [
                    pollLine(7, '2025-05-07T09:00:00Z', { pollId: 'main-poll', question: 'Сегодня, 19.00 North' }),
                    pollLine(8, '2025-05-10T08:00:00Z', { pollId: 'weekend-poll', question: 'Сегодня, 19.00 North' })
                ].join('\n')
            );
            yield* fs.writeFileString(`${root}/review`, 'old');
            yield* fs.writeFileString(`${root}/review.new`, 'stale');
            yield* fs.link(`${root}/review`, `${root}/opened`);
            yield* run.pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            const { mode } = yield* fs.stat(`${root}/review`);
            const [home] = yield* db.select().from(community).where(eq(community.slug, 'review-file'));
            const refs = yield* db
                .select({ sentAt: sourceRef.sentAt })
                .from(sourceRef)
                .where(and(eq(sourceRef.communityId, requiredId(home?.id)), eq(sourceRef.chatId, chatId)));

            const review = yield* fs.readFileString(`${root}/review`);
            expect(review).toBe(`${chatId}|8|2025-05-10\n`);
            expect(mode % 0o1000).toBe(0o600);
            const opened = yield* fs.readFileString(`${root}/opened`);
            expect(opened).toBe('old');
            const temporaryExists = yield* fs.exists(`${root}/review.new`);
            expect(temporaryExists).toBe(false);
            expect(logged.join('')).toContain('"review":1');
            expect(logged.join('')).not.toContain(String(chatId));
            expect(refs).toEqual([{ sentAt: DateTime.toDate(DateTime.makeUnsafe('2025-05-07T09:00:00Z')) }]);
        })
    );

    it.effect('refuses a chat that is the main one or its folder', () =>
        Effect.gen(function* () {
            const line = pollLine(7, '2025-05-07T09:00:00Z', { pollId: 'own-poll', question: 'Сегодня, 19.00 North' });
            const asMain = yield* makeExport('main-id', line, { chatId: -1_000_000_000_077 });
            const asGroup = yield* makeExport('main-id', line, { chatId: -77 });
            const folder = yield* makeExport('main-id', line, { exportDir: 'second/..' });
            const errors = [yield* Effect.flip(asMain.run), yield* Effect.flip(asGroup.run), yield* Effect.flip(folder.run)];

            expect(errors.map(error => error._tag)).toEqual(['MainChatError', 'MainChatError', 'MainChatError']);
        })
    );

    it.effect('refuses a chat or a folder listed twice', () =>
        Effect.gen(function* () {
            const operatorFileService = yield* OperatorFileService;

            const fs = yield* FileSystem.FileSystem;
            const path = yield* fs.makeTempFileScoped();
            const decode = (...others: readonly Parameters<typeof withDefaults>[0][]) =>
                fs
                    .writeFileString(path, JSON.stringify({ ...testConfig, otherChats: others.map(other => withDefaults(other)) }))
                    .pipe(Effect.andThen(operatorFileService.readConfig(path)), Effect.result);
            const results = yield* Effect.all(
                [decode({}, { chatId: 2, exportDir: 'b' }), decode({}, { exportDir: 'b' }), decode({}, { chatId: 2, exportDir: './a/' })],
                { concurrency: 1 }
            );

            expect(results.map(result => Result.isSuccess(result))).toEqual([true, false, false]);
        })
    );
});
