import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { openPglite } from '../provider/open-pglite.provider.ts';
import { migratedSnapshot } from '../task/migrated-snapshot.task.ts';

import { pgliteLayer } from './pglite.layer.ts';

export const snapshotDbLayer = (cache: string) =>
    Layer.unwrap(migratedSnapshot(cache).pipe(Effect.flatMap(openPglite), Effect.map(pgliteLayer)));
