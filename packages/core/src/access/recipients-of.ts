import { isNotEmptyArray } from '@rnw-community/shared';
import { resolveLocale } from '@rondo/contracts';
import { DbService, telegramAccount } from '@rondo/db';
import { inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

export const recipientsOf = Effect.fn('Core.recipientsOf')(function* (tgUserIds: readonly bigint[]) {
    const db = yield* DbService;
    const known = isNotEmptyArray(tgUserIds)
        ? yield* db
              .select({ tgUserId: telegramAccount.tgUserId, languageCode: telegramAccount.languageCode })
              .from(telegramAccount)
              .where(inArray(telegramAccount.tgUserId, [...tgUserIds]))
        : [];

    return tgUserIds.map(tgUserId => ({
        tgUserId,
        locale: resolveLocale(known.find(row => row.tgUserId === tgUserId)?.languageCode)
    }));
});
