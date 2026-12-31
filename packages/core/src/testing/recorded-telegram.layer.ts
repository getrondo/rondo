import { testDbLayer } from '@rondo/db/testing/test-db.layer';
import { makeRecorder, recordingTelegramLayer } from '@rondo/telegram/testing/recording-telegram.layer';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { Access } from '../access/admin-access';

export const recordedTelegramDb = () => {
    const recorder = makeRecorder();

    return { recorder, recordedTelegramDbLayer: Layer.mergeAll(testDbLayer, recordingTelegramLayer(recorder), Access.layerFor([42n])) };
};

export const recordedTelegramDbLayer = Layer.unwrap(Effect.sync(() => recordedTelegramDb().recordedTelegramDbLayer));
