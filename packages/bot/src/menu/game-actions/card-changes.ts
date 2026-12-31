import { isDefined } from '@rnw-community/shared';
import { ActionSchema } from '@rondo/contracts';
import { refusedAsNone, VenueService } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { fromShortId } from '../../utils/from-short-id.util';

import type { MenuUser } from '../screen.interface';

const decodeAction = Schema.decodeUnknownOption(ActionSchema);
const compact = (value: string): string => `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;

export const changeOf = (
    user: MenuUser,
    sessionId: string,
    tap: { readonly op: string; readonly arg: string }
): typeof ActionSchema.Type | null => {
    const self = String(user.tgUserId);
    const venueId = tap.op === 'vs' ? fromShortId(tap.arg) : null;
    const changes: Readonly<Record<string, () => typeof ActionSchema.Type | null>> = {
        p: () => ({ _tag: 'announce_session', sessionId }),
        pm: () => ({ _tag: 'announce_session', sessionId, chatId: self }),
        d: () => ({ _tag: 'delete_session', sessionId }),
        f: () => (/^-\d+$/u.test(tap.arg) ? { _tag: 'forward_poll', sessionId, chatId: tap.arg } : null),
        ts: () => ({ _tag: 'update_session', sessionId, localTime: `${tap.arg.slice(0, 2)}:${tap.arg.slice(2, 4)}`, notify: true }),
        ds: () => ({ _tag: 'update_session', sessionId, localDate: compact(tap.arg), notify: true }),
        vs: () => (isDefined(venueId) ? { _tag: 'update_session', sessionId, venueId, notify: true } : null),
        zi: () => (/^[1-9]\d?$/u.test(tap.arg) ? { _tag: 'update_session', sessionId, capacityMin: Number(tap.arg), notify: true } : null),
        zs: () => ({ _tag: 'update_session', sessionId, capacityMax: tap.arg === '0' ? null : Number(tap.arg), notify: true }),
        xr: () => Option.getOrNull(decodeAction({ _tag: 'cancel_session', sessionId, reason: tap.arg, notify: true }))
    };

    return changes[tap.op]?.() ?? null;
};

export const ownVenue = (user: MenuUser, venueId: string) =>
    Effect.gen(function* () {
        const venueService = yield* VenueService;
        return yield* venueService.require(user.communityId, venueId);
    }).pipe(refusedAsNone);
