import * as Layer from 'effect/Layer';

import { AliasLayer } from '../../alias/layer/alias.layer.ts';
import { ChatService } from '../../chat/service/chat.service.ts';
import { PostDeliveryService } from '../../chat/service/post-delivery.service.ts';
import { GroupSettingsService } from '../../community/service/group-settings.service.ts';
import { PersonLayer } from '../../person/layer/person.layer.ts';
import { RecordLayer } from '../../record/layer/record.layer.ts';
import { ScheduleLayer } from '../../schedule/layer/schedule.layer.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { SignupLayer } from '../../signup/layer/signup.layer.ts';
import { StatisticService } from '../../statistic/service/statistic.service.ts';
import { TeamLayer } from '../../team/layer/team.layer.ts';
import { VenueService } from '../../venue/service/venue.service.ts';

import { DatabaseServicesLayer } from './database-services.layer.ts';

const gameServices = Layer.mergeAll(SessionService.layer, VenueService.layer, StatisticService.layer, PersonLayer).pipe(
    Layer.provideMerge(DatabaseServicesLayer)
);

const communityServices = Layer.merge(GroupSettingsService.layer, AliasLayer).pipe(Layer.provideMerge(gameServices));

const chatServices = ChatService.layer.pipe(Layer.provideMerge(communityServices));

const signupServices = SignupLayer.pipe(Layer.provideMerge(PostDeliveryService.layer.pipe(Layer.provideMerge(chatServices))));

const gameManagement = Layer.merge(RecordLayer, ScheduleLayer).pipe(Layer.provideMerge(signupServices));

export const CoreLayer = TeamLayer.pipe(Layer.provideMerge(gameManagement));
