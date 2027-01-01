import { expect, layer } from '@effect/vitest';
import { MembershipStatusEnum } from '@rondo/contracts';
import { DbService, auditLog, membership, person, telegramAccount } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq } from 'drizzle-orm';

import { PersonService } from '../../src/person/service/person.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { seedCommunity } from '../../src/testing/util/seed-community.util.ts';
import { seedConfig } from '../../src/testing/util/seed-config.util.ts';

layer(CoreTestLayer, { timeout: 60_000 })('players learned from activity', it => {
    it.effect('tracks joins, leaves and rejoins, and follows Telegram renames until an admin renames the player', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;
            const personService = yield* PersonService;

            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('members-fc'));
            const user = { id: 501n, firstName: 'Ivan' };
            const personId = yield* telegramAccountService.syncMember(communityId, user, MembershipStatusEnum.ACTIVE);
            const statusOf = () => db.select({ status: membership.status }).from(membership).where(eq(membership.personId, personId));
            const nameOf = () => db.select({ name: person.displayName }).from(person).where(eq(person.id, personId));
            yield* telegramAccountService.syncMember(communityId, user, MembershipStatusEnum.LEFT);
            const left = yield* statusOf();
            yield* telegramAccountService.syncMember(communityId, { ...user, firstName: 'Ivan P' }, MembershipStatusEnum.ACTIVE);
            const back = yield* statusOf();
            const followed = yield* nameOf();
            yield* personService.rename({ communityId, personId, displayName: 'Captain', actorPersonId: null });
            const [renamed] = yield* db
                .select()
                .from(auditLog)
                .where(and(eq(auditLog.action, 'person.rename'), eq(auditLog.entityId, personId)));
            yield* telegramAccountService.upsert({ ...user, firstName: 'Other' });
            const kept = yield* nameOf();

            expect(renamed).toMatchObject({ diff: null });
            expect(left).toEqual([{ status: 'left' }]);
            expect(back).toEqual([{ status: 'active' }]);
            expect(followed).toEqual([{ name: 'Ivan P' }]);
            expect(kept).toEqual([{ name: 'Captain' }]);
        })
    );

    it.effect('adds players without Telegram, even with the same name', () =>
        recordTelegram(function* () {
            const personService = yield* PersonService;

            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('manual-fc'));
            const first = yield* personService.create({ communityId, displayName: 'Guest One', actorPersonId: null });
            const second = yield* personService.create({ communityId, displayName: 'Guest One', actorPersonId: null });
            const accounts = yield* db.select().from(telegramAccount).where(eq(telegramAccount.personId, first));

            expect(first).not.toBe(second);
            expect(accounts).toEqual([]);
        })
    );
});
