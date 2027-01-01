import { expect, layer } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { type CommunityIdType, ChatPurposeEnum, MembershipStatusEnum } from '@rondo/contracts';
import { DbService, community, pendingAction, telegramChat, telegramPoll, PendingActionStatusEnum } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Random from 'effect/Random';

import { AccessService } from '../../src/community/service/access.service.ts';
import { GroupSettingsService } from '../../src/community/service/group-settings.service.ts';
import { GroupService } from '../../src/group/service/group.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { proposeAs, linkGroup, LocalPostgresLayer, raceDatabaseUrl, seedCommunity, seedConfig } from '../../src/testing.ts';
import { answerAs } from '../@generic/util/answer-as.util.ts';

const racers = 8;
const withoutPostgres = isEmptyString(raceDatabaseUrl);
const postgresLayer = LocalPostgresLayer(raceDatabaseUrl);

const gameOf = (communityId: CommunityIdType) =>
    Effect.gen(function* () {
        const sessionService = yield* SessionService;
        const now = yield* DateTime.now;
        return yield* sessionService.create({
            communityId,
            timezone: 'Europe/Vienna',
            localDate: DateTime.formatIsoDate(DateTime.add(now, { days: 30 })),
            localTime: '19:00',
            venueId: null,
            capacityMax: null,
            title: null,
            actorPersonId: null
        });
    });

const requested = Effect.fn('test.helperAndGroup')(function* (slug: string, base: number) {
    const accessService = yield* AccessService;

    const telegramAccountService = yield* TelegramAccountService;

    const chatId = -94_000_000 - base;
    const { communityId } = yield* seedCommunity(seedConfig(slug));
    yield* linkGroup(communityId, { chatId });
    const personId = yield* telegramAccountService.syncMember(
        communityId,
        { id: BigInt(base), firstName: 'Helper' },
        MembershipStatusEnum.ACTIVE
    );
    yield* accessService.grant({ communityId, personId, grantedBy: null });

    return { communityId, chatId, sessionId: yield* gameOf(communityId) };
});

const atOnce = <Value, Failure, Requirements>(effect: (index: number) => Effect.Effect<Value, Failure, Requirements>) =>
    Effect.all(
        Array.from({ length: racers }, (_, index) => effect(index)),
        { concurrency: 'unbounded' }
    );

layer(postgresLayer, { timeout: 120_000, excludeTestServices: true })('approvals on a real Postgres', it => {
    it.effect.skipIf(withoutPostgres)('posts once for many taps of the approver, and passes a request on once', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
            const { communityId, sessionId, chatId } = yield* requested(`race-approve-${base}`, base);
            const actionId = yield* proposeAs(communityId, BigInt(base), { _tag: 'announce_session', sessionId });
            const other = yield* proposeAs(communityId, BigInt(base), { _tag: 'announce_session', sessionId });
            const asked = yield* atOnce(() => answerAs(actionId, BigInt(base)));
            yield* answerAs(other, BigInt(base));
            const taps = yield* atOnce(index => answerAs(index % 2 === 0 ? actionId : other, 42n));
            const polls = recorder.calls.filter(call => call.method === 'sendPoll' && call.payload.chat_id === chatId);
            const stored = yield* db.select().from(telegramPoll).where(eq(telegramPoll.sessionId, sessionId));

            expect(asked.filter(outcome => outcome._tag === 'awaiting')).toHaveLength(1);
            expect(taps.filter(outcome => outcome._tag === 'done')).toHaveLength(1);
            expect(polls).toHaveLength(1);
            expect(stored).toHaveLength(1);
        })
    );

    it.effect.skipIf(withoutPostgres)('is either withdrawn or posted when both happen at once', () =>
        recordTelegram(function* ({ recorder }) {
            const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
            const { communityId, sessionId, chatId } = yield* requested(`race-withdraw-${base}`, base);
            const actionId = yield* proposeAs(communityId, BigInt(base), { _tag: 'announce_session', sessionId });
            yield* answerAs(actionId, BigInt(base));
            const ends = yield* atOnce(index =>
                index % 2 === 0 ? answerAs(actionId, BigInt(base), { confirm: false }) : answerAs(actionId, 42n)
            );
            const polls = recorder.calls.filter(call => call.method === 'sendPoll' && call.payload.chat_id === chatId);

            expect(ends.filter(({ _tag }) => _tag === 'rejected' || _tag === 'done')).toHaveLength(1);
            expect(polls).toHaveLength(ends.filter(({ _tag }) => _tag === 'done').length);
        })
    );

    it.effect.skipIf(withoutPostgres)('links one main group, whatever is linked at the same time, and drops every open proposal', () =>
        recordTelegram(function* () {
            const groupService = yield* GroupService;

            const accessService = yield* AccessService;
            const groupSettingsService = yield* GroupSettingsService;

            const telegramAccountService = yield* TelegramAccountService;

            const db = yield* DbService;
            const base = yield* Random.nextIntBetween(1_000_000_000, 2_000_000_000);
            const slug = `race-link-${base}`;
            const { communityId } = yield* seedCommunity(seedConfig(slug));
            const personId = yield* telegramAccountService.syncMember(
                communityId,
                { id: BigInt(base), firstName: 'Approver' },
                MembershipStatusEnum.ACTIVE
            );
            yield* accessService.grant({ communityId, personId, grantedBy: null });
            const ids = Array.from({ length: racers }, (_, index) => -95_000_000 - base * 10 - index);
            yield* atOnce(index =>
                groupSettingsService
                    .load({
                        slug,
                        approverTgUserId: base,
                        chats: [{ chatId: ids[index] ?? 0, title: `Group ${index}`, purpose: ChatPurposeEnum.MAIN, weekdays: [] }]
                    })
                    .pipe(
                        Effect.andThen(
                            groupService.link({
                                communityId,
                                chatId: BigInt(ids[index] ?? 0),
                                title: 'Main',
                                type: 'supergroup',
                                actorPersonId: null
                            })
                        ),
                        Effect.ignore
                    )
            );
            const linked = yield* db.select().from(telegramChat).where(eq(telegramChat.communityId, communityId));
            const mains = linked.filter(chat => Object.is(chat.purpose, 'main'));
            const [row] = yield* db.select({ since: community.liveSince }).from(community).where(eq(community.id, communityId));
            const sessionId = yield* gameOf(communityId);
            const proposals = yield* atOnce(() =>
                proposeAs(communityId, 42n, { _tag: 'announce_session', sessionId, chatId: String(mains[0]?.chatId) })
            );
            yield* atOnce(() =>
                groupService.setSwitch({ communityId, chatId: mains[0]?.chatId ?? 0n, actorPersonId: null }, { isPosting: true })
            );
            const open = yield* db
                .select()
                .from(pendingAction)
                .where(and(eq(pendingAction.communityId, communityId), eq(pendingAction.status, PendingActionStatusEnum.PROPOSED)));

            expect(mains).toHaveLength(1);
            expect(row?.since).toBeInstanceOf(Date);
            expect(proposals).toHaveLength(racers);
            expect(open).toEqual([]);
        })
    );
});
