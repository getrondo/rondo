import * as Layer from 'effect/Layer';

import { ConversationService } from '../../conversation/service/conversation.service.ts';
import { PlaceService } from '../../place/service/place.service.ts';
import { ToolProposalService } from '../../proposal/service/tool-proposal.service.ts';
import { AssistantService } from '../service/assistant.service.ts';

export const AssistantLayer = Layer.merge(AssistantService.layer, PlaceService.layer).pipe(
    Layer.provide(ToolProposalService.layer),
    Layer.provideMerge(ConversationService.layer)
);
