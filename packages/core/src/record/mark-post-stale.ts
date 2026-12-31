import { isString } from '@rnw-community/shared';
import { gamePost } from '@rondo/db/schema/play.schema';
import { Db } from '@rondo/db/service/db.service';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';

// Only the outermost transaction can safely flush these edits to Telegram
export const ChangedLists = Context.Reference<Set<string> | null>('@rondo/core/ChangedLists', { defaultValue: () => null });

export const markPostStale = Effect.fn('Core.markPostStale')(function* (game: string | SQL, kind: 'record' | 'list' | 'both' = 'record') {
    const db = yield* Db;
    const changed = yield* db
        .update(gamePost)
        .set({ shown: null })
        .where(
            and(
                eq(gamePost.status, 'sent'),
                isString(game) ? eq(gamePost.sessionId, game) : game,
                ...(kind === 'both' ? [] : [eq(gamePost.kind, kind)])
            )
        )
        .returning({ id: gamePost.sessionId, kind: gamePost.kind });
    const lists = yield* ChangedLists;
    for (const row of changed) {
        if (row.kind === 'list') {
            lists?.add(row.id);
        }
    }
});

// A list of a past game keeps the names it had, unless a person is erased
export const invalidateNames = (personIds: readonly string[], games: 'recruiting' | 'all' = 'recruiting') => {
    const people = sql`any(${sql.param([...personIds])}::uuid[])`;
    return markPostStale(
        sql`${gamePost.sessionId} in (
        select session_id from scheduling.signup where person_id = ${people} or guest_of_person_id = ${people}
        union select session_id from play.team_member where person_id = ${people}
        union select session_id from play.lineup_entry where person_id = ${people}
    )${games === 'all' ? sql`` : sql` and ${gamePost.refreshAt} is not null`}`,
        'list'
    );
};
