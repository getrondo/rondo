import { testDbLayer } from '@rondo/db/testing/test-db.layer';
import * as Layer from 'effect/Layer';

import { Access } from '../access/admin-access';

export const recordedTelegramDbLayer = Layer.mergeAll(testDbLayer, Access.layerFor([42n]));
