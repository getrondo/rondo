import { isDefined } from '@rnw-community/shared';
import { priceRule } from '@rondo/db/schema/finance.schema';
import { session } from '@rondo/db/schema/scheduling.schema';
import { Db } from '@rondo/db/service/db.service';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import type { GamePrices } from './payment.model';

type Role = 'field' | 'gk' | 'guest';

const scopeRank: Readonly<Record<string, number>> = { session: 0, venue: 1, series: 2, activity: 3, community: 4 };

interface Candidate {
    readonly scope: string;
    readonly hasHeadcount: boolean;
    readonly amountCents: number;
}

const bestOf = (candidates: readonly Candidate[]): number | null => {
    const [best] = candidates.toSorted(
        (left, right) =>
            (scopeRank[left.scope] ?? 9) - (scopeRank[right.scope] ?? 9) || Number(right.hasHeadcount) - Number(left.hasHeadcount)
    );

    return best?.amountCents ?? null;
};

export const pricesOf = Effect.fn('Core.pricesOf')(function* (sessionId: string, fieldHeadcount: number) {
    const db = yield* Db;
    const [game] = yield* db
        .select({
            communityId: session.communityId,
            activityId: session.activityId,
            seriesId: session.seriesId,
            venueId: session.venueId,
            localDate: session.localDate
        })
        .from(session)
        .where(eq(session.id, sessionId));

    if (!isDefined(game)) {
        return { field: null, gk: null, guest: null } satisfies GamePrices;
    }

    const scopes = [
        and(eq(priceRule.scope, 'session'), eq(priceRule.scopeId, sessionId)),
        ...(isDefined(game.venueId) ? [and(eq(priceRule.scope, 'venue'), eq(priceRule.scopeId, game.venueId))] : []),
        ...(isDefined(game.seriesId) ? [and(eq(priceRule.scope, 'series'), eq(priceRule.scopeId, game.seriesId))] : []),
        and(eq(priceRule.scope, 'activity'), eq(priceRule.scopeId, game.activityId)),
        eq(priceRule.scope, 'community')
    ];
    const rules = yield* db
        .select({
            scope: priceRule.scope,
            appliesTo: priceRule.appliesTo,
            amountCents: priceRule.amountCents,
            hasHeadcount: sql<boolean>`${priceRule.headcount} is not null`
        })
        .from(priceRule)
        .where(
            and(
                eq(priceRule.communityId, game.communityId),
                sql`${priceRule.valid} @> ${game.localDate}::date`,
                or(isNull(priceRule.headcount), sql`${priceRule.headcount} @> ${fieldHeadcount}::int`),
                or(...scopes)
            )
        );
    const priceFor = (role: Role): number | null => bestOf(rules.filter(rule => rule.appliesTo === role));
    const field = priceFor('field');

    return { field, gk: priceFor('gk') ?? field, guest: priceFor('guest') ?? field } satisfies GamePrices;
});
