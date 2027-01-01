import * as Layer from 'effect/Layer';

import { DecisionOutcomeService } from '../../approval/service/decision-outcome.service.ts';
import { GameActionService } from '../../game/service/game-action.service.ts';
import { GameDraftService } from '../../game/service/game-draft.service.ts';
import { GameEditService } from '../../game/service/game-edit.service.ts';
import { GamePreviewService } from '../../game/service/game-preview.service.ts';
import { HomeService } from '../../game/service/home.service.ts';
import { ReceiptService } from '../../game/service/receipt.service.ts';
import { TeamEntryService } from '../../team/service/team-entry.service.ts';
import { TeamNoticeService } from '../../team/service/team-notice.service.ts';
import { TeamPublishService } from '../../team/service/team-publish.service.ts';
import { TeamRosterService } from '../../team/service/team-roster.service.ts';
import { TeamViewService } from '../../team/service/team-view.service.ts';

import { BotFoundationLayer } from './bot-foundation.layer.ts';

const menus = Layer.mergeAll(
    DecisionOutcomeService.layer,
    GamePreviewService.layer,
    HomeService.layer,
    ReceiptService.layer,
    TeamNoticeService.layer,
    TeamViewService.layer
).pipe(Layer.provideMerge(BotFoundationLayer));

const flows = Layer.mergeAll(GameDraftService.layer, GameEditService.layer, TeamRosterService.layer).pipe(Layer.provideMerge(menus));

export const BotLayer = Layer.mergeAll(GameActionService.layer, TeamEntryService.layer, TeamPublishService.layer).pipe(
    Layer.provideMerge(flows)
);
