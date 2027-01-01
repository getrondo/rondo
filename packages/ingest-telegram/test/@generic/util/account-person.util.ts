import { requiredId } from '@rondo/contracts/testing';
import { DbService, telegramAccount } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

export const accountPerson = Effect.fn('test.accountPerson')(function* (id: number) {
    const db = yield* DbService;
    const [row] = yield* db
        .select()
        .from(telegramAccount)
        .where(eq(telegramAccount.tgUserId, BigInt(id)));

    return requiredId(row?.personId);
});
