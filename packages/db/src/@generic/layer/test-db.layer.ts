import { join } from 'node:path';

import { migrationsFolder } from '../constant/migrations-folder.constant.ts';

import { snapshotDbLayer } from './snapshot-db.layer.ts';

export const testDbLayer = snapshotDbLayer(join(migrationsFolder, '../node_modules/.cache/pglite'));
