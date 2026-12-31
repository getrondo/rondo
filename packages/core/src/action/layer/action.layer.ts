import * as Layer from 'effect/Layer';

import { ActionSummaryService } from '../service/action-summary.service.ts';
import { ActionTargetService } from '../service/action-target.service.ts';
import { ActionService } from '../service/action.service.ts';
import { DecisionService } from '../service/decision.service.ts';
import { NoticePreviewService } from '../service/notice-preview.service.ts';
import { ProposalService } from '../service/proposal.service.ts';
import { SessionActionService } from '../service/session-action.service.ts';

const previews = NoticePreviewService.layer.pipe(Layer.provideMerge(ActionSummaryService.layer));
const execution = ActionService.layer.pipe(Layer.provide(SessionActionService.layer));

export const ActionLayer = DecisionService.layer.pipe(
    Layer.provideMerge(Layer.merge(execution, ProposalService.layer)),
    Layer.provide(ActionTargetService.layer),
    Layer.provideMerge(previews)
);
