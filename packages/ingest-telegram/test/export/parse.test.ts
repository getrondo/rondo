import { join } from 'node:path';

import * as NodeServices from '@effect/platform-node/NodeServices';
import { describe, it as test, expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Layer from 'effect/Layer';

import { ExportService } from '../../src/export/service/export.service.ts';
import { parseHtmlPage } from '../../src/export/util/parse-html-page.util.ts';
import { testConfig } from '../@generic/constant/test-config.constant.ts';

const page = `<!DOCTYPE html><html><body><div class="history">
<div class="message service" id="message1"><div class="body details">Someone joined the group</div></div>
<div class="message default clearfix" id="message2"><div class="body">
<div class="pull_right date details" title="1 June 2023, 20:23:12">20:23</div>
<div class="from_name">Org</div>
<div class="text">Не забываем отметиться</div>
</div></div>
<div class="message default clearfix joined" id="message3"><div class="body">
<div class="pull_right date details" title="01.06.2023 20:24:00 UTC+02:00">20:24</div>
<div class="forwarded_from details">Forwarded from Org</div>
<div class="media_wrap clearfix"><div class="media_poll"><div class="question bold">Игра в пятницу</div><div class="details">Poll</div><div class="answer">- +</div><div class="answer">- -</div></div></div>
</div></div>
<div class="message default clearfix" id="message4"><div class="body">
<div class="pull_right date details" title="2 June 2023, 09:00:00">09:00</div>
<div class="from_name">Player</div>
<div class="reply_to details">In reply to <a href="#go_to_message2" onclick="return GoToMessage(2)">this message</a></div>
</div></div>
</div></body></html>`;

describe('Telegram HTML export parsing', () => {
    const { messages, lastAuthor } = parseHtmlPage(page, undefined, 'Europe/Vienna');

    test('parses service and user messages in order', () => {
        expect(messages.map(entry => [entry.id, entry.kind])).toEqual([
            [1, 'service'],
            [2, 'message'],
            [3, 'message'],
            [4, 'message']
        ]);
        expect(lastAuthor).toBe('Player');
    });

    test('interprets named-month timestamps as Vienna local time and keeps explicit offsets', () => {
        expect(messages[1]?.sentAt?.toISOString()).toBe('2023-06-01T18:23:12.000Z');
        expect(messages[2]?.sentAt?.toISOString()).toBe('2023-06-01T18:24:00.000Z');
    });

    test('carries the author over to joined messages and reads polls', () => {
        expect(messages[2]).toMatchObject({
            author: 'Org',
            forwardedFrom: 'Org',
            poll: { question: 'Игра в пятницу', answers: ['+', '-'] }
        });
    });

    test('reads replies', () => {
        expect(messages[3]).toMatchObject({ replyTo: 2 });
    });
});

layer(ExportService.layer.pipe(Layer.provideMerge(NodeServices.layer)))('HTML export files', it => {
    it.effect('reads messages.html as page one and carries the author through numbered pages in order', () =>
        Effect.gen(function* () {
            const reader = yield* ExportService;
            const fs = yield* FileSystem.FileSystem;
            const directory = yield* fs.makeTempDirectoryScoped();

            yield* fs.writeFileString(
                join(directory, 'messages10.html'),
                '<div class="message" id="message10"><div class="body"></div></div>'
            );
            yield* fs.writeFileString(
                join(directory, 'messages2.html'),
                '<div class="message" id="message5"><div class="body"></div></div>'
            );
            yield* fs.writeFileString(join(directory, 'messages.html'), page);
            const { messages } = yield* reader.readMessages(directory, testConfig);

            expect(messages.map(({ id }) => id)).toEqual([1, 2, 3, 4, 5, 10]);
            expect(messages.slice(-2).map(({ author }) => author)).toEqual(['Player', 'Player']);
        })
    );
});
