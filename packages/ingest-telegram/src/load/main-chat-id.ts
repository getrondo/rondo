import { DbService, community, telegramChat } from '@rondo/db';
import { and, asc, eq, notInArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import type { CommunitySettingsSchema } from '@rondo/contracts';

export const mainChatId = Effect.fn('IngestTelegram.mainChatId')(function* ({
    slug,
    otherChats = []
}: typeof CommunitySettingsSchema.fields.ingest.schema.Type) {
    const db = yield* DbService;
    const others = otherChats.map(({ chatId }) => BigInt(chatId));
    const [row] = yield* db
        .select({ chatId: telegramChat.chatId })
        .from(telegramChat)
        .innerJoin(community, eq(community.id, telegramChat.communityId))
        .where(and(eq(community.slug, slug), eq(telegramChat.purpose, 'main'), notInArray(telegramChat.chatId, others)))
        .orderBy(asc(telegramChat.createdAt), asc(telegramChat.chatId))
        .limit(1);

    return Option.fromNullishOr(row).pipe(Option.map(({ chatId }) => Number(chatId)));
});
