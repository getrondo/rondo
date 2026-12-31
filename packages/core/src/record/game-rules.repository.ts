import { isDefined } from '@rnw-community/shared';
import { DbService, gameRules } from '@rondo/db';
import { and, desc, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import type { SessionViewInterface } from '../session/interface/session-view.interface.ts';
import type { GameRulesType } from '@rondo/board';

const defaults = { minutes: 7, goalLimit: 2, drawRule: 'players_decide' } as const satisfies Omit<GameRulesType, 'fieldCount'>;

const rulesIn = ({ minutes, goalLimit, drawRule, fieldCount }: typeof gameRules.$inferSelect): GameRulesType => ({
    minutes,
    goalLimit,
    drawRule,
    fieldCount
});

// Without rules of its own a game takes those last chosen for as many teams on as many pitches
export const rulesOf = Effect.fn('Core.rulesOf')(function* (
    game: Pick<SessionViewInterface, 'id' | 'communityId' | 'fieldsPlanned'>,
    teamCount: number
) {
    const db = yield* DbService;
    const [own] = yield* db.select().from(gameRules).where(eq(gameRules.sessionId, game.id));

    if (isDefined(own)) {
        return rulesIn(own);
    }

    const fieldCount = game.fieldsPlanned === 2 && teamCount > 3 ? 2 : 1;
    const [like] = yield* db
        .select()
        .from(gameRules)
        .where(and(eq(gameRules.communityId, game.communityId), eq(gameRules.teamCount, teamCount), eq(gameRules.fieldCount, fieldCount)))
        .orderBy(desc(gameRules.updatedAt))
        .limit(1);

    return isDefined(like) ? rulesIn(like) : { ...defaults, fieldCount };
});

export const setRules = Effect.fn('Core.setRules')(function* (input: {
    readonly game: Pick<SessionViewInterface, 'id' | 'communityId'>;
    readonly teamCount: number;
    readonly rules: GameRulesType;
    readonly actorPersonId: string | null;
}) {
    const db = yield* DbService;
    const values = { ...input.rules, teamCount: input.teamCount, updatedBy: input.actorPersonId };

    yield* db
        .insert(gameRules)
        .values({ ...values, sessionId: input.game.id, communityId: input.game.communityId })
        .onConflictDoUpdate({ target: gameRules.sessionId, set: values });
});
