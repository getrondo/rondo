import { isDefined } from '@rnw-community/shared';
import { DbService, session, sessionChange } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Predicate from 'effect/Predicate';

import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { addMillis } from '../@generic/util/add-millis.util.ts';
import { AuditService } from '../audit/service/audit.service.ts';
import { GamePostService } from '../post/service/game-post.service.ts';
import { gameDurationMinutes } from '../session/constant/game-duration-minutes.constant.ts';
import { changedCapacity } from '../session/util/changed-capacity.util.ts';
import { instantOf } from '../session/util/instant-of.util.ts';
import { isClosed } from '../session/util/is-closed.util.ts';
import { SeatService } from '../signup/service/seat.service.ts';

import type { SessionPatchInterface } from '../session/interface/session-patch.interface.ts';
import type { SessionViewInterface } from '../session/interface/session-view.interface.ts';

const requireChangeable = (game: SessionViewInterface, patch: SessionPatchInterface) => {
    if (game.status === 'cancelled' || game.status === 'moved') {
        return ActionFailedError.make({ failure: { code: 'game_over' } });
    }

    const isSeen = !isDefined(patch.seen) || (patch.seen.capacityMin === game.capacityMin && patch.seen.capacityMax === game.capacityMax);

    return isSeen ? Effect.void : ActionFailedError.make({ failure: { code: 'preview_changed' } });
};

export const updateSession = Effect.fn('Core.updateSession')(function* (
    before: SessionViewInterface,
    patch: SessionPatchInterface,
    timezone: string,
    actorPersonId: string | null
) {
    const seatService = yield* SeatService;
    const db = yield* DbService;
    yield* db.transaction(() =>
        Effect.gen(function* () {
            const gamePostService = yield* GamePostService;
            const auditService = yield* AuditService;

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
                yield* seatService.fill(before.id, capacity.capacityMax);
            } else {
                yield* gamePostService.markStale(before.id, 'list');
            }
            yield* db.insert(sessionChange).values({ sessionId: before.id, actorPersonId, diff: { before, patch } });
            yield* auditService.record({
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
