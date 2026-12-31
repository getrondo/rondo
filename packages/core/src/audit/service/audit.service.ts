import { isDefined } from '@rnw-community/shared';
import { auditLog, DbService } from '@rondo/db';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import type { AuditEntryInterface } from '../interface/audit-entry.interface.ts';

export class AuditService extends Context.Service<AuditService>()('@rondo/core/AuditService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const record = Effect.fn('AuditService.record')(function* (entry: AuditEntryInterface) {
            yield* db.insert(auditLog).values({
                communityId: entry.communityId,
                actorPersonId: entry.actorPersonId,
                actorKind: isDefined(entry.actorPersonId) ? 'user' : 'bot',
                action: entry.action,
                entityType: entry.entityType,
                entityId: entry.entityId,
                diff: entry.diff ?? null
            });
        });

        return { record };
    })
}) {
    static readonly layer = Layer.effect(AuditService, AuditService.make);
}
