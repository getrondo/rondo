import { isDefined } from '@rnw-community/shared';
import { session, sessionChange } from '@rondo/db/schema/scheduling.schema';
import { Db } from '@rondo/db/service/db.service';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Predicate from 'effect/Predicate';

import { recordAudit } from '../audit/record-audit';
import { ActionFailedError } from '../error/action-failed.error';
import { markPostStale } from '../record/mark-post-stale';
import { fillFreeSeats } from '../signups/signup.service';
import { addMillis } from '../utils/add-millis.util';

import { changedCapacity } from './capacity';
import { gameDurationMinutes, instantOf } from './local-time';
import { isClosed, type SessionPatch, type SessionView } from './session.model';

const requireChangeable = (game: SessionView, patch: SessionPatch) => {
    if (game.status === 'cancelled' || game.status === 'moved') {
        return ActionFailedError.make({ failure: { code: 'game_over' } });
    }

    const isSeen = !isDefined(patch.seen) || (patch.seen.capacityMin === game.capacityMin && patch.seen.capacityMax === game.capacityMax);

    return isSeen ? Effect.void : ActionFailedError.make({ failure: { code: 'preview_changed' } });
};

export const updateSession = Effect.fn('Core.updateSession')(function* (
    before: SessionView,
    patch: SessionPatch,
    timezone: string,
    actorPersonId: string | null
) {
    const db = yield* Db;
    yield* db.transaction(() =>
        Effect.gen(function* () {
            const [current] = yield* db
                .select({ status: session.status, capacityMin: session.capacityMin, capacityMax: session.capacityMax })
                .from(session)
                .where(eq(session.id, before.id))
                .for('update');
            yield* requireChangeable({ ...before, ...current }, patch);
            const changed = isDefined(patch.capacityMin) || Predicate.isNotUndefined(patch.capacityMax);
            const capacity = changedCapacity({ ...before, ...current }, patch);
            const localDate = patch.localDate ?? before.localDate;
            const localTime = patch.localTime ?? before.localTime;
            const startsAt = instantOf(localDate, localTime, timezone);

            yield* db
                .update(session)
                .set({
                    ...(isDefined(patch.localDate) || isDefined(patch.localTime)
                        ? { localDate, startsAt, endsAt: addMillis(startsAt, gameDurationMinutes * 60_000) }
                        : {}),
                    ...(Predicate.isNotUndefined(patch.venueId) ? { venueId: patch.venueId } : {}),
                    ...(changed ? capacity : {}),
                    ...(Predicate.isNotUndefined(patch.fieldsPlanned) ? { fieldsPlanned: patch.fieldsPlanned } : {})
                })
                .where(eq(session.id, before.id));
            if (changed && !isClosed(current?.status ?? before.status)) {
                yield* fillFreeSeats(before.id, capacity.capacityMax);
            } else {
                yield* markPostStale(before.id, 'list');
            }
            yield* db.insert(sessionChange).values({ sessionId: before.id, actorPersonId, diff: { before, patch } });
            yield* recordAudit({
                communityId: before.communityId,
                actorPersonId,
                action: 'session.update',
                entityType: 'session',
                entityId: before.id,
                diff: patch
            });
        })
    );
});
