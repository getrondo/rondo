import { AssistantTestLayer } from '@rondo/assistant/testing';
import { LocalPostgresLayer, raceDatabaseUrl } from '@rondo/core/testing';
import * as Layer from 'effect/Layer';

import { BotLayer } from '../../../src/update/layer/bot.layer.ts';
import { silentModel } from '../constant/silent-model.constant.ts';
import { testClock } from '../constant/test-clock.constant.ts';

export const RaceMenuLayer = Layer.merge(BotLayer, AssistantTestLayer(silentModel)).pipe(
    Layer.provideMerge(LocalPostgresLayer(raceDatabaseUrl)),
    Layer.merge(testClock.FixedClockLayer)
);
