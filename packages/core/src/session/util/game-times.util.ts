import { isDefined } from '@rnw-community/shared';

import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { gameDurationMinutes } from '../constant/game-duration-minutes.constant.ts';

import { durationOf } from './duration-of.util.ts';
import { instantOf } from './instant-of.util.ts';

import type { SessionPatchInterface } from '../interface/session-patch.interface.ts';
import type { SessionViewInterface } from '../interface/session-view.interface.ts';

const create = ({
    localDate,
    localTime,
    timezone,
    duration
}: {
    readonly localDate: string;
    readonly localTime: string;
    readonly timezone: string;
    readonly duration: number;
}) => {
    const startsAt = instantOf(localDate, localTime, timezone);
    return { localDate, startsAt, endsAt: addMillis(startsAt, duration * 60_000) };
};

const change = (game: SessionViewInterface, patch: SessionPatchInterface, timezone: string) => {
    if (isDefined(patch.localDate) || isDefined(patch.localTime)) {
        return create({
            localDate: patch.localDate ?? game.localDate,
            localTime: patch.localTime ?? game.localTime,
            timezone,
            duration: patch.duration ?? durationOf(game)
        });
    }
    return isDefined(patch.duration) ? { endsAt: addMillis(game.startsAt, patch.duration * 60_000) } : {};
};

const endsAt = (game: Pick<SessionViewInterface, 'endsAt' | 'startsAt'>) =>
    game.endsAt ?? addMillis(game.startsAt, gameDurationMinutes * 60_000);

export const gameTimes = { create, change, endsAt };
