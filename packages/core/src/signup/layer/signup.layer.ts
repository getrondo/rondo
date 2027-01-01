import * as Layer from 'effect/Layer';

import { SignupNoticeRepository } from '../repository/signup-notice.repository.ts';
import { PlayerListService } from '../service/player-list.service.ts';
import { PollAudienceService } from '../service/poll-audience.service.ts';
import { PollClosureService } from '../service/poll-closure.service.ts';
import { PollTemplateService } from '../service/poll-template.service.ts';
import { PollService } from '../service/poll.service.ts';
import { SeatService } from '../service/seat.service.ts';
import { SignupInvitationService } from '../service/signup-invitation.service.ts';
import { SignupNoticeService } from '../service/signup-notice.service.ts';
import { SignupPreferenceService } from '../service/signup-preference.service.ts';
import { SignupService } from '../service/signup.service.ts';
import { VoteService } from '../service/vote.service.ts';

const signups = Layer.mergeAll(
    SignupPreferenceService.layer,
    PollClosureService.layer,
    VoteService.layer,
    SignupService.layer,
    PollAudienceService.layer,
    PollTemplateService.layer
).pipe(Layer.provideMerge(SeatService.layer));

export const SignupLayer = PollService.layer.pipe(
    Layer.provideMerge(
        Layer.mergeAll(SignupNoticeService.layer, PlayerListService.layer).pipe(
            Layer.provide(SignupInvitationService.layer.pipe(Layer.provideMerge(SignupNoticeRepository.layer))),
            Layer.provideMerge(signups)
        )
    )
);
