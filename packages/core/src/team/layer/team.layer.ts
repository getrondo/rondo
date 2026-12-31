import * as Layer from 'effect/Layer';

import { LineupRepository } from '../repository/lineup.repository.ts';
import { LineupDeliveryService } from '../service/lineup-delivery.service.ts';
import { LineupPasteService } from '../service/lineup-paste.service.ts';
import { LineupPlanService } from '../service/lineup-plan.service.ts';
import { LineupPublishService } from '../service/lineup-publish.service.ts';
import { TeamDraftService } from '../service/team-draft.service.ts';
import { TeamInputService } from '../service/team-input.service.ts';
import { TeamPreferenceService } from '../service/team-preference.service.ts';
import { TeamScheduleService } from '../service/team-schedule.service.ts';
import { TeamService } from '../service/team.service.ts';

const inputs = TeamInputService.layer.pipe(Layer.provideMerge(TeamPreferenceService.layer));
const drafts = TeamDraftService.layer.pipe(Layer.provideMerge(inputs));
const plans = LineupPlanService.layer.pipe(Layer.provideMerge(drafts));
const publication = LineupPublishService.layer.pipe(
    Layer.provide(LineupRepository.layer),
    Layer.provideMerge(Layer.merge(plans, LineupDeliveryService.layer))
);

export const TeamLayer = Layer.mergeAll(TeamService.layer, LineupPasteService.layer, TeamScheduleService.layer).pipe(
    Layer.provideMerge(publication)
);
