import * as Layer from 'effect/Layer';

import { PlayerListService } from '../service/player-list.service.ts';
import { PollAudienceService } from '../service/poll-audience.service.ts';
import { PollClosureService } from '../service/poll-closure.service.ts';
import { PollTemplateService } from '../service/poll-template.service.ts';
import { PollService } from '../service/poll.service.ts';
import { SeatService } from '../service/seat.service.ts';
import { SignupService } from '../service/signup.service.ts';
import { VoteService } from '../service/vote.service.ts';

const signups = Layer.mergeAll(
    PollClosureService.layer,
    VoteService.layer,
    SignupService.layer,
    PollAudienceService.layer,
    PollTemplateService.layer
).pipe(Layer.provideMerge(SeatService.layer));

export const SignupLayer = PollService.layer.pipe(Layer.provideMerge(PlayerListService.layer.pipe(Layer.provideMerge(signups))));
