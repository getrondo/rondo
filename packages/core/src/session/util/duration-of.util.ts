import { isDefined } from '@rnw-community/shared';

import { gameDurationMinutes } from '../constant/game-duration-minutes.constant.ts';

import type { SessionViewInterface } from '../interface/session-view.interface.ts';

export const durationOf = ({ startsAt, endsAt }: Pick<SessionViewInterface, 'startsAt' | 'endsAt'>): number =>
    isDefined(endsAt) ? Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000) : gameDurationMinutes;
