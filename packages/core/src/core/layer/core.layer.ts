import * as Layer from 'effect/Layer';

import { AliasLayer } from '../../alias/layer/alias.layer.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { ChatService } from '../../chat/service/chat.service.ts';
import { PostDeliveryService } from '../../chat/service/post-delivery.service.ts';
import { AccessService } from '../../community/service/access.service.ts';
import { CommunityService } from '../../community/service/community.service.ts';
import { GroupSettingsService } from '../../community/service/group-settings.service.ts';
import { PublishClaimService } from '../../lineup/service/publish-claim.service.ts';
import { RosterService } from '../../lineup/service/roster.service.ts';
import { SquadService } from '../../lineup/service/squad.service.ts';
import { PersonLayer } from '../../person/layer/person.layer.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { PollPostService } from '../../post/service/poll-post.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { SignupLayer } from '../../signup/layer/signup.layer.ts';
import { ParticipationService } from '../../statistic/service/participation.service.ts';
import { StatisticService } from '../../statistic/service/statistic.service.ts';
import { GameHistoryService } from '../../suggestion/service/game-history.service.ts';
import { VenueService } from '../../venue/service/venue.service.ts';

const databaseServices = Layer.mergeAll(
    AuditService.layer,
    GamePostService.layer,
    PollPostService.layer,
    ParticipationService.layer,
    GameHistoryService.layer,
    AccessService.layer,
    CommunityService.layer,
    RosterService.layer,
    SquadService.layer,
    PublishClaimService.layer
);

const gameServices = Layer.mergeAll(SessionService.layer, VenueService.layer, StatisticService.layer, PersonLayer).pipe(
    Layer.provideMerge(databaseServices)
);

const communityServices = Layer.merge(GroupSettingsService.layer, AliasLayer).pipe(Layer.provideMerge(gameServices));

const chatServices = ChatService.layer.pipe(Layer.provideMerge(communityServices));

export const CoreLayer = SignupLayer.pipe(Layer.provideMerge(PostDeliveryService.layer.pipe(Layer.provideMerge(chatServices))));
