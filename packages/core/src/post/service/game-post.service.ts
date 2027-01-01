import { isString } from '@rnw-community/shared';
import { gamePost, DbService, GamePostKindEnum, LineupDeliveryStatusEnum } from '@rondo/db';
import { eq, and, type SQL, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ChangedLists } from '../constant/changed-lists.constant.ts';

import type { SessionIdType, PersonIdType } from '@rondo/contracts';

export class GamePostService extends Context.Service<GamePostService>()('@rondo/core/GamePostService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const markStale = Effect.fn('GamePostService.markStale')(function* (
            game: SessionIdType | SQL,
            kind: GamePostKindEnum | 'both' = GamePostKindEnum.RECORD
        ) {
            const changed = yield* db
                .update(gamePost)
                .set({ shown: null })
                .where(
                    and(
                        eq(gamePost.status, LineupDeliveryStatusEnum.SENT),
                        isString(game) ? eq(gamePost.sessionId, game) : game,
                        ...(kind === 'both' ? [] : [eq(gamePost.kind, kind)])
                    )
                )
                .returning({ id: gamePost.sessionId, kind: gamePost.kind });
            const lists = yield* ChangedLists;
            for (const row of changed) {
                if (row.kind === GamePostKindEnum.LIST) {
                    lists?.add(row.id);
                }
            }
        });

        // A list of a past game keeps the names it had, unless a person is erased
        const invalidateNames = Effect.fn('GamePostService.invalidateNames')(function* (
            personIds: readonly PersonIdType[],
            games: 'recruiting' | 'all' = 'recruiting'
        ) {
            const people = sql`any(${sql.param([...personIds])}::uuid[])`;
            return yield* markStale(
                sql`${gamePost.sessionId} in (
        select session_id from scheduling.signup where person_id = ${people} or guest_of_person_id = ${people}
        union select session_id from play.team_member where person_id = ${people}
        union select session_id from play.lineup_entry where person_id = ${people}
    )${games === 'all' ? sql`` : sql` and ${gamePost.refreshAt} is not null`}`,
                GamePostKindEnum.LIST
            );
        });

        return { markStale, invalidateNames };
    })
}) {
    static readonly layer = Layer.effect(GamePostService, GamePostService.make);
}
