import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type PersonIdType, AliasLinkMethodEnum, AliasLinkStatusEnum, AliasResolutionEnum } from '@rondo/contracts';
import { DbService, aliasLink, lineupEntry, EntryResolutionEnum } from '@rondo/db';
import { and, eq, inArray, ne } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';

import type { AliasType } from '../type/alias.type.ts';

interface Decision {
    readonly alias: Pick<AliasType, 'id' | 'communityId'>;
    readonly personId: PersonIdType;
    readonly status: AliasLinkStatusEnum;
    readonly actorPersonId: PersonIdType | null;
}

const always = '(,)';

export class AliasDecisionService extends Context.Service<AliasDecisionService>()('@rondo/core/AliasDecisionService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const record = Effect.fn('AliasDecisionService.record')(function* ({ alias, personId, status, actorPersonId }: Decision) {
            const decidedAt = yield* DateTime.nowAsDate;

            yield* db.delete(aliasLink).where(and(eq(aliasLink.aliasId, alias.id), eq(aliasLink.personId, personId)));
            yield* db.insert(aliasLink).values({
                communityId: alias.communityId,
                aliasId: alias.id,
                personId,
                during: always,
                method: AliasLinkMethodEnum.ADMIN,
                status,
                decidedBy: actorPersonId,
                decidedAt
            });
        });

        const linkedPersonsOf = Effect.fn('AliasDecisionService.linkedPersonsOf')(function* (alias: AliasType) {
            const entries = yield* db
                .selectDistinct({ personId: lineupEntry.personId })
                .from(lineupEntry)
                .where(
                    and(
                        eq(lineupEntry.aliasId, alias.id),
                        eq(lineupEntry.isGuest, false),
                        inArray(lineupEntry.resolvedBy, [EntryResolutionEnum.VOTE, EntryResolutionEnum.ALIAS])
                    )
                );
            const approvals = yield* db
                .selectDistinct({ personId: aliasLink.personId })
                .from(aliasLink)
                .where(and(eq(aliasLink.aliasId, alias.id), eq(aliasLink.status, AliasLinkStatusEnum.APPROVED)));

            return new Set([...entries, ...approvals].map(({ personId }) => personId).filter(personId => isDefined(personId)));
        });

        const requireNoOtherPeriod = Effect.fn('AliasDecisionService.requireNoOtherPeriod')(function* (
            alias: AliasType,
            personId: PersonIdType
        ) {
            const persons = [...(yield* linkedPersonsOf(alias))].filter(other => other !== personId);
            const isWhole = persons.every(other => other === alias.personId) && alias.resolution === AliasResolutionEnum.VOTE;
            const approved = yield* db
                .select({ id: aliasLink.id })
                .from(aliasLink)
                .where(
                    and(
                        eq(aliasLink.aliasId, alias.id),
                        eq(aliasLink.status, AliasLinkStatusEnum.APPROVED),
                        ne(aliasLink.personId, personId)
                    )
                );

            if (isNotEmptyArray(approved) || (isNotEmptyArray(persons) && !isWhole)) {
                return yield* ActionFailedError.make({ failure: { code: 'other_period' } });
            }

            return personId;
        });

        return { record, linkedPersonsOf, requireNoOtherPeriod };
    })
}) {
    static readonly layer = Layer.effect(AliasDecisionService, AliasDecisionService.make);
}
