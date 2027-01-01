import { isDefined } from '@rnw-community/shared';
import { teamDraft, DbService } from '@rondo/db';
import { lte, isNull, or, eq, and, sql, gt, isNotNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { publishBusyMs } from '../constant/publish-busy-ms.constant.ts';

import type { SessionIdType } from '@rondo/contracts';

export class PublishClaimService extends Context.Service<PublishClaimService>()('@rondo/core/PublishClaimService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const claim = Effect.fn('PublishClaimService.claim')(function* (sessionId: SessionIdType, now: Date) {
            const [claimed] = yield* db
                .update(teamDraft)
                .set({ publishToken: sql`gen_random_uuid()`, publishAt: now })
                .where(
                    and(
                        eq(teamDraft.sessionId, sessionId),
                        or(isNull(teamDraft.publishToken), lte(teamDraft.publishAt, addMillis(now, -publishBusyMs)))
                    )
                )
                .returning({ token: teamDraft.publishToken });

            return claimed?.token ?? null;
        });

        const isPublishing = Effect.fn('PublishClaimService.isPublishing')(function* (sessionId: SessionIdType) {
            const now = yield* DateTime.nowAsDate;
            const [busy] = yield* db
                .select({ sessionId: teamDraft.sessionId })
                .from(teamDraft)
                .where(
                    and(
                        eq(teamDraft.sessionId, sessionId),
                        isNotNull(teamDraft.publishToken),
                        gt(teamDraft.publishAt, addMillis(now, -publishBusyMs))
                    )
                );

            return isDefined(busy);
        });

        return { claim, isPublishing };
    })
}) {
    static readonly layer = Layer.effect(PublishClaimService, PublishClaimService.make);
}
