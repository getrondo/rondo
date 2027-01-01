import { isDefined } from '@rnw-community/shared';
import { auditLog, DbService, ActorKindEnum } from '@rondo/db';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import type { AliasIdType, CommunityIdType, LineupEntryIdType, PersonIdType, SessionIdType, VenueIdType } from '@rondo/contracts';

type AuditTarget =
    | { readonly entityType: 'alias'; readonly entityId: AliasIdType }
    | { readonly entityType: 'lineup_entry'; readonly entityId: LineupEntryIdType }
    | { readonly entityType: 'person'; readonly entityId: PersonIdType }
    | { readonly entityType: 'session'; readonly entityId: SessionIdType }
    | { readonly entityType: 'telegram_chat'; readonly entityId: string }
    | { readonly entityType: 'venue'; readonly entityId: VenueIdType };

interface AuditEvent {
    readonly communityId: CommunityIdType;
    readonly actorPersonId: PersonIdType | null;
    readonly action: string;
    readonly diff?: unknown;
}

export class AuditService extends Context.Service<AuditService>()('@rondo/core/AuditService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const record = Effect.fn('AuditService.record')(function* (entry: AuditEvent & AuditTarget) {
            yield* db.insert(auditLog).values({
                communityId: entry.communityId,
                actorPersonId: entry.actorPersonId,
                actorKind: isDefined(entry.actorPersonId) ? ActorKindEnum.USER : ActorKindEnum.BOT,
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
