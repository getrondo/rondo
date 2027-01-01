import { expect, layer } from '@effect/vitest';
import {
    type AliasIdType,
    type PersonIdType,
    AliasLinkMethodEnum,
    AliasLinkStatusEnum,
    AliasResolutionEnum,
    MembershipStatusEnum
} from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, aliasLink, lineupEntry, personAlias, EntryResolutionEnum } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { AliasLinkService } from '../../src/alias/service/alias-link.service.ts';
import { IngestService } from '../../src/ingest/service/ingest.service.ts';
import { PersonMergeService } from '../../src/person/service/person-merge.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { CoreTestLayer, seedConfig } from '../../src/testing.ts';
import { seedAliases } from '../@generic/util/seed-aliases.util.ts';

const nextLineupAt = new Date('2026-05-11T15:00:00Z');
const linkColumns = {
    status: aliasLink.status,
    personId: aliasLink.personId,
    during: sql<string>`${aliasLink.during}::text`,
    method: aliasLink.method,
    decidedBy: aliasLink.decidedBy,
    decidedAt: aliasLink.decidedAt
};

layer(CoreTestLayer, { timeout: 60_000 })('alias approvals', it => {
    it.effect('records approvals and rejections and refuses to touch periods of another player', () =>
        recordTelegram(function* () {
            const aliasLinkService = yield* AliasLinkService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, account, aliasId, sessionId } = yield* seedAliases('decide-fc', 270n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const second = yield* telegramAccountService.syncMember(
                communityId,
                { id: 279n, firstName: 'Second' },
                MembershipStatusEnum.ACTIVE
            );
            const gonzo = { communityId, aliasId: aliasId('гонзо'), actorPersonId: account };
            const linksOf = (id: AliasIdType) => db.select(linkColumns).from(aliasLink).where(eq(aliasLink.aliasId, id));
            yield* aliasLinkService.linkAlias({ ...gonzo, personId: account });
            const approved = yield* linksOf(gonzo.aliasId);
            const relinked = yield* Effect.flip(aliasLinkService.linkAlias({ ...gonzo, personId: second }));
            yield* aliasLinkService.unlinkAlias(gonzo);
            const rejected = yield* linksOf(gonzo.aliasId);
            const oleg = { communityId, aliasId: aliasId('олег'), actorPersonId: null };
            yield* db
                .update(lineupEntry)
                .set({ personId: second, resolvedBy: EntryResolutionEnum.VOTE })
                .where(and(eq(lineupEntry.aliasId, oleg.aliasId), eq(lineupEntry.sessionId, sessionId)));
            const overwritten = yield* Effect.flip(aliasLinkService.linkAlias({ ...oleg, personId: account }));

            expect(approved.map(({ status, personId, during, decidedBy }) => [status, personId, during, decidedBy])).toEqual([
                ['approved', account, '(,)', account]
            ]);
            expect(relinked._tag).toBe('ActionFailedError');
            expect(rejected.map(({ status, personId }) => [status, personId])).toEqual([['rejected', account]]);
            expect(overwritten).toMatchObject({ failure: { code: 'other_period' } });
        })
    );

    it.effect('refuses to undo a nickname with periods of several players at once', () =>
        recordTelegram(function* () {
            const aliasLinkService = yield* AliasLinkService;
            const db = yield* DbService;
            const { communityId, account, aliasId, organizer } = yield* seedAliases('periods-fc', 280n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const row = {
                communityId,
                aliasId: aliasId('гонзо'),
                method: AliasLinkMethodEnum.OWNER_LIST,
                status: AliasLinkStatusEnum.APPROVED
            };
            yield* db.insert(aliasLink).values([
                { ...row, personId: account, during: '[2025-01-01,2025-06-01)' },
                { ...row, personId: organizer, during: '[2025-06-01,2025-12-01)' }
            ]);
            const refused = yield* Effect.flip(aliasLinkService.unlinkAlias({ communityId, aliasId: row.aliasId, actorPersonId: null }));

            expect(refused).toMatchObject({ _tag: 'ActionFailedError' });
        })
    );

    it.effect('moves decisions in a merge and refuses contradicting ones', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;
            const personMergeService = yield* PersonMergeService;
            const db = yield* DbService;
            const { communityId, account, aliasId } = yield* seedAliases('merge-decide-fc', 290n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const second = yield* telegramAccountService.syncMember(
                communityId,
                { id: 299n, firstName: 'Second' },
                MembershipStatusEnum.ACTIVE
            );
            const third = yield* telegramAccountService.syncMember(
                communityId,
                { id: 298n, firstName: 'Third' },
                MembershipStatusEnum.ACTIVE
            );
            const row = {
                communityId,
                aliasId: aliasId('гонзо'),
                method: AliasLinkMethodEnum.OWNER_LIST,
                status: AliasLinkStatusEnum.APPROVED
            };
            yield* db.insert(aliasLink).values([
                { ...row, personId: account, during: '[2025-01-01,2025-06-01)' },
                { ...row, personId: second, during: '[2025-03-01,2025-12-01)' },
                { ...row, personId: third, during: '[2025-03-01,2025-04-01)', status: AliasLinkStatusEnum.REJECTED }
            ]);
            const merge = (fromPersonId: PersonIdType) =>
                personMergeService.merge({ communityId, fromPersonId, intoPersonId: account, actorPersonId: null });
            yield* merge(second);
            const moved = yield* db.select(linkColumns).from(aliasLink).where(eq(aliasLink.personId, account));
            const refused = yield* Effect.flip(merge(third));

            expect(moved.map(({ during, status }) => [during, status])).toEqual([['[2025-01-01,2025-12-01)', 'approved']]);
            expect(refused._tag).toBe('ActionFailedError');
        })
    );

    it.effect('pins an approved nickname in a new live line-up and keeps it when the nickname becomes shared', () =>
        recordTelegram(function* () {
            const ingestService = yield* IngestService;

            const db = yield* DbService;
            const slug = 'pin-live-fc';
            const { communityId, account, aliasId, organizer, sessionId } = yield* seedAliases(slug, 300n, '🟢Я, Зорро\n🔵Олег, Зорро');
            yield* db.insert(aliasLink).values({
                communityId,
                aliasId: aliasId('зорро'),
                personId: account,
                during: '[2026-05-01,2026-06-01)',
                method: AliasLinkMethodEnum.OWNER_LIST,
                status: AliasLinkStatusEnum.APPROVED
            });
            yield* ingestService.groupMessage(communityId, seedConfig(slug), {
                chatId: -300n,
                isMain: true,
                messageId: 2,
                sentAt: nextLineupAt,
                senderPersonId: organizer,
                senderTgUserId: 300n,
                senderName: 'Org',
                isTrusted: true,
                text: 'Составы на сегодня, North:\n🟢Я, Зорро\n🔵Олег, Зорро'
            });
            const [alias] = yield* db
                .select()
                .from(personAlias)
                .where(eq(personAlias.id, aliasId('зорро')));
            const pinned = yield* db
                .select()
                .from(lineupEntry)
                .where(and(eq(lineupEntry.aliasId, aliasId('зорро')), eq(lineupEntry.personId, account)));
            const links = yield* db
                .select(linkColumns)
                .from(aliasLink)
                .where(eq(aliasLink.aliasId, aliasId('зорро')));

            expect(alias?.kind).toBe('placeholder');
            expect(pinned.map(entry => entry.sessionId)).toContain(sessionId);
            expect(pinned).toHaveLength(2);
            expect(links).toHaveLength(1);
        })
    );

    it.effect('refuses to replace a whole link by votes that was approved', () =>
        recordTelegram(function* () {
            const aliasLinkService = yield* AliasLinkService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, account, aliasId, organizer, sessionId } = yield* seedAliases(
                'approved-whole-fc',
                310n,
                '🟢Я, Гонзо\n🔵Олег, Семён'
            );
            const second = yield* telegramAccountService.syncMember(
                communityId,
                { id: 319n, firstName: 'Second' },
                MembershipStatusEnum.ACTIVE
            );
            const id = aliasId('гонзо');
            yield* db.update(personAlias).set({ personId: account, resolution: AliasResolutionEnum.VOTE }).where(eq(personAlias.id, id));
            yield* db
                .update(lineupEntry)
                .set({ personId: account, resolvedBy: EntryResolutionEnum.ALIAS })
                .where(and(eq(lineupEntry.aliasId, id), eq(lineupEntry.sessionId, sessionId)));
            yield* db.insert(aliasLink).values({
                communityId,
                aliasId: id,
                personId: account,
                during: '[2026-05-01,2026-06-01)',
                method: AliasLinkMethodEnum.OWNER_LIST,
                status: AliasLinkStatusEnum.APPROVED,
                decidedBy: organizer
            });
            const refused = yield* Effect.flip(
                aliasLinkService.linkAlias({ communityId, aliasId: id, personId: second, actorPersonId: null })
            );

            expect(refused).toMatchObject({ failure: { code: 'other_period' } });
        })
    );

    it.effect('approves the nickname of a merged player and refuses one that was rejected for the survivor', () =>
        recordTelegram(function* () {
            const personMergeService = yield* PersonMergeService;
            const db = yield* DbService;
            const { communityId, account, aliasId } = yield* seedAliases('merge-approve-fc', 330n, '🟢Я, Гонзо\n🔵Олег, Семён');
            const personOf = Effect.fn('test.personOf')(function* (norm: string) {
                const [alias] = yield* db
                    .select()
                    .from(personAlias)
                    .where(eq(personAlias.id, aliasId(norm)));

                return requiredId(alias?.personId);
            });
            yield* db.insert(aliasLink).values({
                communityId,
                aliasId: aliasId('олег'),
                personId: account,
                during: '(,)',
                method: AliasLinkMethodEnum.ADMIN,
                status: AliasLinkStatusEnum.REJECTED
            });
            const merge = (fromPersonId: PersonIdType) =>
                personMergeService.merge({ communityId, fromPersonId, intoPersonId: account, actorPersonId: null });
            const approvedPerson = yield* personOf('гонзо');
            yield* merge(approvedPerson);
            const rejectedPerson = yield* personOf('олег');
            const refused = yield* Effect.flip(merge(rejectedPerson));
            const links = yield* db
                .select(linkColumns)
                .from(aliasLink)
                .where(eq(aliasLink.aliasId, aliasId('гонзо')));

            expect(links.map(({ status, personId, during }) => [status, personId, during])).toEqual([['approved', account, '(,)']]);
            expect(refused).toMatchObject({ failure: { code: 'nickname_rejected' } });
        })
    );
});
