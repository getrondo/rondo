import { join } from 'node:path';

import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { OperatorFileService } from '../../@generic/service/operator-file.service.ts';
import { ExportService } from '../../export/service/export.service.ts';
import { ImportService } from '../../import/service/import.service.ts';

import type { importSettings } from '../../@generic/constant/import-settings.constant.ts';

export class IngestionService extends Context.Service<IngestionService>()('@rondo/ingest-telegram/IngestionService', {
    make: Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const operatorFileService = yield* OperatorFileService;
        const exportService = yield* ExportService;
        const importService = yield* ImportService;

        const ingest = Effect.fn('IngestionService.ingest')(function* ({
            exportDir,
            configPath,
            allowRemoval,
            acknowledgeLive,
            reviewFile
        }: Effect.Success<typeof importSettings>) {
            const config = yield* operatorFileService.readConfig(configPath);

            const { messages, fileSha256 } = yield* exportService.readMessages(exportDir, config);
            const snapshot = yield* exportService.readSnapshot(exportDir);
            const otherChats = [];

            for (const chat of config.otherChats ?? []) {
                const content = yield* exportService.readTelethonChat(join(exportDir, chat.exportDir));
                otherChats.push(content);
            }

            const { review, ...stats } = yield* importService.importMessages({
                config,
                messages,
                fileSha256,
                snapshot,
                allowRemoval,
                acknowledgeLive,
                otherChats
            });

            yield* Effect.logInfo('Telegram export ingested', { ...stats, review: review.length });

            if (Option.isSome(reviewFile)) {
                const lines = review.map(({ chatId, messageId, localDate }) => `${chatId ?? 'main'}|${messageId}|${localDate}\n`);
                const temporary = `${reviewFile.value}.new`;
                yield* fs.remove(temporary, { force: true });
                yield* fs.writeFileString(temporary, lines.join(''), { mode: 0o600, flag: 'wx' });
                yield* fs.rename(temporary, reviewFile.value);
            }

            return stats;
        });

        return { ingest };
    })
}) {
    static readonly layer = Layer.effect(IngestionService, IngestionService.make);
}
