import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

import { isNotEmptyArray, isDefined, isNotEmptyString } from '@rnw-community/shared';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { ExportPagesNotFoundError } from '../error/export-pages-not-found.error.ts';
import { MainChatError } from '../error/main-chat.error.ts';
import { MissingChatExportError } from '../error/missing-chat-export.error.ts';
import { parseHtmlPage } from '../util/parse-html-page.util.ts';
import { parseJsonExport } from '../util/parse-json-export.util.ts';
import { parseSnapshot } from '../util/parse-snapshot.util.ts';
import { parseTelethonExport } from '../util/parse-telethon-export.util.ts';

import type { ChatContentInterface } from '../interface/chat-content.interface.ts';
import type { CommunitySettingsSchema } from '@rondo/contracts';
import type { TelegramMessageType, TelegramSnapshotInterface } from '@rondo/core';

const ChatSchema = Schema.Struct({ id: Schema.optional(Schema.Int) });

const supergroupOffset = 1_000_000_000_000;

const pageOrder = (name: string): number => Number(/messages(\d+)\.html$/u.exec(name)?.[1] ?? 1);

export class ExportService extends Context.Service<ExportService>()('@rondo/ingest-telegram/ExportService', {
    make: Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;

        const readExport = Effect.fn('ExportService.readExport')(function* (
            exportDir: string,
            config: typeof CommunitySettingsSchema.fields.ingest.schema.Type
        ) {
            const pages = (yield* fs.readDirectory(exportDir))
                .filter(name => /^messages\d*\.html$/u.test(name))
                .toSorted((a, b) => pageOrder(a) - pageOrder(b));

            if (!isNotEmptyArray(pages)) {
                return yield* ExportPagesNotFoundError.make({ exportDir });
            }

            const hash = createHash('sha256');
            const messages: TelegramMessageType[] = [];
            let author: string | undefined;

            for (const page of pages) {
                const html = yield* fs.readFileString(join(exportDir, page));
                hash.update(html);
                const parsed = parseHtmlPage(html, author, config.timeZone);
                messages.push(...parsed.messages);
                author = parsed.lastAuthor;
            }

            return { messages, fileSha256: hash.digest('hex') };
        });

        // Telegram Desktop writes a group id without its sign and the -100 of supergroups
        const assertOtherChats = Effect.fn('ExportService.assertOtherChats')(function* (
            { otherChats = [] }: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
            mainId: Option.Option<number>
        ) {
            const mainIds = new Set(Option.toArray(mainId).flatMap(id => [-id, -supergroupOffset - id]));
            const found = otherChats.find(({ chatId }) => mainIds.has(chatId));

            return yield* isDefined(found) ? MainChatError.make({ exportDir: found.exportDir }) : Effect.void;
        });

        const assertOtherFolders = Effect.fn('ExportService.assertOtherFolders')(function* (
            exportDir: string,
            { otherChats = [] }: typeof CommunitySettingsSchema.fields.ingest.schema.Type
        ) {
            const found = otherChats.find(chat => resolve(exportDir, chat.exportDir) === resolve(exportDir));

            return yield* isDefined(found) ? MainChatError.make({ exportDir: found.exportDir }) : Effect.void;
        });

        const readMessages = Effect.fn('ExportService.readMessages')(function* (
            exportDir: string,
            config: typeof CommunitySettingsSchema.fields.ingest.schema.Type
        ) {
            yield* assertOtherFolders(exportDir, config);
            const jsonPath = join(exportDir, 'result.json');

            if (!(yield* fs.exists(jsonPath))) {
                return yield* readExport(exportDir, config);
            }

            const json = yield* fs.readFileString(jsonPath);

            const { id } = yield* Schema.decodeEffect(Schema.fromJsonString(ChatSchema))(json);
            yield* assertOtherChats(config, Option.fromNullishOr(id));

            return { messages: yield* parseJsonExport(json), fileSha256: createHash('sha256').update(json).digest('hex') };
        });

        const readerOf = Effect.fn('ExportService.readerOf')(function* (exportDir: string) {
            const names = (yield* fs.readDirectory(exportDir)).toSorted();

            const readAll = Effect.fn('ExportService.readAll')(function* (pattern: RegExp) {
                const contents: string[] = [];
                for (const name of names.filter(entry => pattern.test(entry))) {
                    const content = yield* fs.readFileString(join(exportDir, name));
                    contents.push(content);
                }
                return contents;
            });
            return readAll;
        });

        const readSnapshot = Effect.fn('ExportService.readSnapshot')(function* (exportDir: string) {
            const readAll = yield* readerOf(exportDir);
            const [messages] = yield* readAll(/^messages\.jsonl$/u);

            if (!isDefined(messages)) {
                return Option.none<TelegramSnapshotInterface>();
            }

            const users = yield* readAll(/^users\d*\.json$/u);
            const votes = yield* readAll(/^votes\d*\.jsonl$/u);
            const snapshot = yield* parseSnapshot({ users, messages, votes });

            return Option.fromNullishOr(snapshot);
        });

        const readTelethonChat = Effect.fn('ExportService.readTelethonChat')(function* (exportDir: string) {
            const readAll = yield* readerOf(exportDir);
            const [messages] = yield* readAll(/^messages\.jsonl$/u);

            if (!isNotEmptyString(messages?.trim())) {
                return yield* MissingChatExportError.make({ exportDir });
            }

            const parsed = yield* parseTelethonExport({
                messages,
                users: yield* readAll(/^users.*\.json$/u),
                votes: yield* readAll(/^votes\d*\.jsonl$/u)
            });

            return { messages: parsed.messages, snapshot: Option.fromNullishOr(parsed.snapshot) } satisfies ChatContentInterface;
        });

        return { readMessages, readSnapshot, readTelethonChat };
    })
}) {
    static readonly layer = Layer.effect(ExportService, ExportService.make);
}
