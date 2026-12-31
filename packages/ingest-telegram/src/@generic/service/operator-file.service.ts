import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CommunitySettingsSchema } from '@rondo/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { PrivateFileError } from '../error/private-file.error.ts';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

const othersModes = 0o100;

const operatorConfig = CommunitySettingsSchema.fields.ingest.schema.check(
    Schema.makeFilter(({ otherChats = [] }) => new Set(otherChats.map(({ exportDir }) => resolve(exportDir))).size === otherChats.length)
);

export class OperatorFileService extends Context.Service<OperatorFileService>()('@rondo/ingest-telegram/OperatorFileService', {
    make: Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;

        const readPrivateFile = Effect.fn('OperatorFileService.readPrivateFile')(function* (path: string) {
            const realPath = yield* fs.realPath(path);
            const { mode } = yield* fs.stat(realPath);

            if (`${realPath}${sep}`.startsWith(repositoryRoot)) {
                return yield* PrivateFileError.make({ reason: 'the file must be outside the repository' });
            }

            if (mode % othersModes !== 0) {
                return yield* PrivateFileError.make({ reason: 'the file must be readable by its owner only' });
            }

            return yield* fs.readFileString(realPath);
        });

        const readConfig = Effect.fn('OperatorFileService.readConfig')(function* (configPath: string) {
            const raw = yield* fs.readFileString(configPath);

            return yield* Schema.decodeEffect(Schema.fromJsonString(operatorConfig))(raw);
        });

        return { readPrivateFile, readConfig };
    })
}) {
    static readonly layer = Layer.effect(OperatorFileService, OperatorFileService.make);
}
