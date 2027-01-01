import { AssistantTestLayer } from '@rondo/assistant/testing';
import { CoreTestLayer } from '@rondo/core/testing';
import * as Layer from 'effect/Layer';

import { BotLayer } from '../../../src/update/layer/bot.layer.ts';
import { silentModel } from '../constant/silent-model.constant.ts';
import { testClock } from '../constant/test-clock.constant.ts';

export const MenuTestLayer = Layer.merge(BotLayer, AssistantTestLayer(silentModel)).pipe(
    Layer.provideMerge(CoreTestLayer),
    Layer.merge(testClock.FixedClockLayer)
);
