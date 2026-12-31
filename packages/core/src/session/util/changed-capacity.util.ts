import { isDefined } from '@rnw-community/shared';
import * as Predicate from 'effect/Predicate';

import { minimumOf } from './minimum-of.util.ts';

import type { SessionPatchInterface } from '../interface/session-patch.interface.ts';
import type { SessionViewInterface } from '../interface/session-view.interface.ts';

export const changedCapacity = (game: SessionViewInterface, patch: SessionPatchInterface) => {
    const maximum = Predicate.isUndefined(patch.capacityMax) ? game.capacityMax : patch.capacityMax;
    const capacityMax = isDefined(patch.capacityMin) && isDefined(maximum) ? Math.max(patch.capacityMin, maximum) : maximum;

    return {
        capacityMin: minimumOf(patch.capacityMin ?? game.capacityMin, capacityMax, patch.fieldsPlanned ?? game.fieldsPlanned),
        capacityMax
    };
};
