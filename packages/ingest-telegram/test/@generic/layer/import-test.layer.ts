import { CoreTestLayer } from '@rondo/core/testing';
import * as Layer from 'effect/Layer';

import { ApprovalService } from '../../../src/approval/service/approval.service.ts';
import { GameDecisionService } from '../../../src/approval/service/game-decision.service.ts';
import { ImportLayer } from '../../../src/import/layer/import.layer.ts';

export const ImportTestLayer = Layer.mergeAll(ImportLayer, ApprovalService.layer, GameDecisionService.layer).pipe(
    Layer.provideMerge(CoreTestLayer)
);
