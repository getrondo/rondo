import { DbService, assistantMessage } from '@rondo/db';
import { desc, eq } from 'drizzle-orm';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import type { ModelMessage } from 'ai';

const historyTurns = 12;

export class ConversationService extends Context.Service<ConversationService>()('@rondo/assistant/ConversationService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const load = Effect.fn('ConversationService.load')(function* (tgUserId: bigint) {
            const rows = yield* db
                .select({ role: assistantMessage.role, content: assistantMessage.content, at: assistantMessage.at })
                .from(assistantMessage)
                .where(eq(assistantMessage.tgUserId, tgUserId))
                .orderBy(desc(assistantMessage.at))
                .limit(historyTurns);

            return rows
                .toSorted((left, right) => left.at.getTime() - right.at.getTime())
                .map((row): ModelMessage => ({ role: row.role, content: row.content }));
        });

        const append = Effect.fn('ConversationService.append')(function* (
            tgUserId: bigint,
            turns: readonly { readonly role: 'user' | 'assistant'; readonly content: string }[]
        ) {
            const base = yield* Clock.currentTimeMillis;

            yield* db
                .insert(assistantMessage)
                .values(turns.map((turn, index) => ({ tgUserId, role: turn.role, content: turn.content, at: new Date(base + index) })));
        });

        const clear = Effect.fn('ConversationService.clear')(function* (tgUserId: bigint) {
            yield* db.delete(assistantMessage).where(eq(assistantMessage.tgUserId, tgUserId));
        });
        return { load, append, clear };
    })
}) {
    static readonly layer = Layer.effect(ConversationService, ConversationService.make);
}
