import { isDefined } from '@rnw-community/shared';
import * as Predicate from 'effect/Predicate';

import { minimumOf, type SessionPatch, type SessionView } from './session.model';

export const changedCapacity = (game: SessionView, patch: SessionPatch) => {
    const maximum = Predicate.isUndefined(patch.capacityMax) ? game.capacityMax : patch.capacityMax;
    const capacityMax = isDefined(patch.capacityMin) && isDefined(maximum) ? Math.max(patch.capacityMin, maximum) : maximum;

    return {
        capacityMin: minimumOf(patch.capacityMin ?? game.capacityMin, capacityMax, patch.fieldsPlanned ?? game.fieldsPlanned),
        capacityMax
    };
};
