import { MembershipStatusEnum, SessionStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, personAlias, session } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { IngestService } from '../../../src/ingest/service/ingest.service.ts';
import { TelegramAccountService } from '../../../src/person/service/telegram-account.service.ts';
import { seedCommunity, seedConfig } from '../../../src/testing.ts';

const lineupAt = new Date('2026-05-04T15:00:00Z');
export const seedAliases = Effect.fn('test.seedAliases')(function* (slug: string, orgId: bigint, lineup: string) {
    const ingestService = yield* IngestService;

    const telegramAccountService = yield* TelegramAccountService;
    const db = yield* DbService;
    const config = seedConfig(slug);
    const { communityId } = yield* seedCommunity(config);
    const organizer = yield* telegramAccountService.upsert({ id: orgId, firstName: 'Org' });
    yield* ingestService.groupMessage(communityId, config, {
        chatId: -orgId,
        isMain: true,
        messageId: 1,
        sentAt: lineupAt,
        senderPersonId: organizer,
        senderTgUserId: orgId,
        senderName: 'Org',
        isTrusted: true,
        text: `Составы на сегодня, North:\n${lineup}`
    });
    yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.communityId, communityId));
    const [game] = yield* db.select().from(session).where(eq(session.communityId, communityId));
    const aliases = yield* db.select().from(personAlias).where(eq(personAlias.communityId, communityId));
    const account = yield* telegramAccountService.syncMember(
        communityId,
        { id: orgId + 1n, firstName: 'Tele', lastName: 'Gram' },
        MembershipStatusEnum.ACTIVE
    );

    return {
        communityId,
        organizer,
        account,
        sessionId: requiredId(game?.id),
        aliasId: (norm: string) => requiredId(aliases.find(alias => alias.aliasNorm === norm)?.id)
    };
});
