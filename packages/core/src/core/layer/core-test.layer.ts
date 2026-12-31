import { testDbLayer } from '@rondo/db/testing';
import * as ConfigProvider from 'effect/ConfigProvider';
import * as Layer from 'effect/Layer';

import { CoreLayer } from './core.layer.ts';

export const CoreTestLayer = CoreLayer.pipe(
    Layer.provideMerge(testDbLayer),
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ RONDO_OWNER_TG_USER_IDS: '42' })))
);
