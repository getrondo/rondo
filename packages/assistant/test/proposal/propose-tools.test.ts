import { expect, layer } from '@effect/vitest';
import { type CommunityIdType, DrawRuleEnum, WinRuleEnum, LocaleEnum, MembershipStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DecisionService, SessionService, TelegramAccountService } from '@rondo/core';
import { linkGroup, CoreTestLayer, seedCommunity, seedConfig } from '@rondo/core/testing';
import { DbService, pendingAction, personAlias } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { askAssistant } from '../@generic/util/ask-assistant.util.ts';
import { toolModel } from '../@generic/util/tool-model.util.ts';

const ask = Effect.fn('Testing.ask')(function* (communityId: CommunityIdType, toolName: string, input: Readonly<Record<string, unknown>>) {
    const db = yield* DbService;
    const model = toolModel({ toolName, input });
    const reply = yield* askAssistant(communityId, model);
    const [row] = yield* db
        .select()
        .from(pendingAction)
        .where(eq(pendingAction.id, requiredId(reply.proposals[0]?.actionId)));

    return { id: row?.id, summary: row?.summary, kind: row?.kind, payload: row?.payload, tools: model.doGenerateCalls[0]?.tools };
});

layer(CoreTestLayer, { timeout: 60_000 })('assistant proposals', it => {
    it.effect('builds the right action for every propose tool', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;

            const sessionService = yield* SessionService;

            const db = yield* DbService;
            const { communityId, venueIdByName } = yield* seedCommunity(seedConfig('tools-fc'));
            const venueId = requiredId(venueIdByName.get('Park Field'));
            const sessionId = yield* sessionService.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-12-04',
                localTime: '19:00',
                venueId,
                capacityMax: 14,
                title: null,
                actorPersonId: null
            });
            const personId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 5001n, firstName: 'Player' },
                MembershipStatusEnum.ACTIVE
            );
            const otherId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 5002n, firstName: 'Other' },
                MembershipStatusEnum.ACTIVE
            );
            const [alias] = yield* db.insert(personAlias).values({ communityId, alias: 'Nick', aliasNorm: 'nick' }).returning();
            const aliasId = requiredId(alias?.id);
            const cases: readonly [string, Readonly<Record<string, unknown>>, Readonly<Record<string, unknown>>][] = [
                [
                    'propose_create_session',
                    { localDate: '2026-12-11', localTime: '19:30', venueId, capacityMax: 16, fieldsPlanned: 2, announce: true },
                    { _tag: 'create_session', venueId, capacityMax: 16, fieldsPlanned: 2, announce: true, title: null }
                ],
                [
                    'propose_update_session',
                    { sessionId, localTime: '20:00', capacityMin: 12, capacityMax: 18, notify: true },
                    { _tag: 'update_session', sessionId, localTime: '20:00', capacityMin: 12, capacityMax: 18, notify: true }
                ],
                [
                    'propose_cancel_session',
                    { sessionId, reason: 'weather', notify: false },
                    { _tag: 'cancel_session', sessionId, reason: 'weather', notify: false }
                ],
                [
                    'propose_announce_session',
                    { sessionId, note: 'Bring a ball' },
                    { _tag: 'announce_session', sessionId, note: 'Bring a ball' }
                ],
                [
                    'propose_publish_teams',
                    { sessionId, teamCount: 2 },
                    { _tag: 'publish_teams', sessionId, teams: [{ ordinal: 1 }, { ordinal: 2 }] }
                ],
                ['propose_link_alias', { aliasId, personId }, { _tag: 'link_alias', aliasId, personId }],
                ['propose_unlink_alias', { aliasId }, { _tag: 'unlink_alias', aliasId }],
                [
                    'propose_rename_person',
                    { personId, displayName: 'New Name' },
                    { _tag: 'rename_person', personId, displayName: 'New Name' }
                ],
                ['propose_grant_admin', { personId: otherId }, { _tag: 'grant_admin', personId: otherId }],
                ['propose_create_person', { displayName: 'Offline Player' }, { _tag: 'create_person', displayName: 'Offline Player' }],
                [
                    'propose_create_venue',
                    { name: 'River Court', station: 'U1', shortName: null },
                    { _tag: 'create_venue', name: 'River Court', station: 'U1' }
                ],
                [
                    'propose_update_venue',
                    { venueId, alias: 'park', active: false },
                    { _tag: 'update_venue', venueId, alias: 'park', active: false }
                ],
                ['propose_set_level', { personId, level: 7 }, { _tag: 'set_rating', personId, level: 7 }]
            ];

            for (const [toolName, input, expected] of cases) {
                const proposal = yield* ask(communityId, toolName, input);

                expect({ toolName, ...proposal }).toMatchObject({ toolName, kind: expected._tag, payload: expected });
            }
        })
    );

    it.effect('approves automatic pitch sizes and protects sizes explicitly given in the same update', () =>
        recordTelegram(function* () {
            const sessions = yield* SessionService;
            const decisions = yield* DecisionService;
            const { communityId, venueIdByName } = yield* seedCommunity(seedConfig('tools-update-fields'));
            const sessionId = yield* sessions.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-12-04',
                localTime: '19:00',
                venueId: requiredId(venueIdByName.get('Park Field')),
                fieldsPlanned: 1,
                capacityMin: 10,
                capacityMax: 15,
                actorPersonId: null,
                title: null
            });
            const change = Effect.fn('Testing.changeFields')(function* (fieldsPlanned: number, capacityMax?: number) {
                const proposal = yield* ask(communityId, 'propose_update_session', {
                    sessionId,
                    fieldsPlanned,
                    capacityMax,
                    notify: false
                });
                expect(proposal.summary).toContain(fieldsPlanned === 2 ? '2 поля' : '1 поле');
                yield* decisions.decide({
                    actionId: requiredId(proposal.id),
                    tgUserId: 42n,
                    confirm: true,
                    context: id =>
                        Effect.succeed({
                            communityId: id,
                            timezone: 'Europe/Vienna',
                            group: Option.none(),
                            groupLocale: LocaleEnum.UK,
                            actorPersonId: null,
                            requester: 42n
                        })
                });
                return yield* sessions.require(communityId, sessionId);
            });
            expect(yield* change(2)).toMatchObject({ fieldsPlanned: 2, capacityMax: 30, capacityMin: 20, customCapacity: false });
            expect(yield* change(1)).toMatchObject({ fieldsPlanned: 1, capacityMax: 15, capacityMin: 10, customCapacity: false });
            expect(yield* change(2, 24)).toMatchObject({ fieldsPlanned: 2, capacityMax: 24, customCapacity: true });
            expect(yield* change(1)).toMatchObject({ fieldsPlanned: 1, capacityMax: 24, customCapacity: true });
        })
    );

    it.effect('previews and posts a two-pitch booking with the rules approved before history changed', () =>
        recordTelegram(function* ({ recorder }) {
            const sessions = yield* SessionService;
            const decisions = yield* DecisionService;
            const db = yield* DbService;
            const { communityId, venueIdByName } = yield* seedCommunity(seedConfig('tools-rules'));
            const venueId = requiredId(venueIdByName.get('Park Field'));
            yield* linkGroup(communityId, { chatId: -9510, title: 'Pitch' }, 42);
            const base = { communityId, timezone: 'Europe/Vienna', venueId, localTime: '19:00', actorPersonId: null, title: null };
            yield* sessions.create({
                ...base,
                localDate: '2026-11-27',
                capacityMax: 28,
                capacityMin: 17,
                fieldsPlanned: 2,
                settings: { duration: 120, minutes: 8, goalLimit: 3, drawRule: DrawRuleEnum.PENALTIES, winRule: WinRuleEnum.ROUND_ROBIN }
            });
            const { payload } = yield* ask(communityId, 'propose_create_session', {
                localDate: '2026-12-04',
                localTime: '19:00',
                venueId,
                announce: true
            });
            const [row] = yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId));
            expect(row?.summary).toContain('2 поля');
            expect(row?.summary).toContain('120 хв · матч 8′ · до 3 голів');
            expect(row?.summary).toContain('Кожен з кожним');
            expect(payload).toMatchObject({ fieldsPlanned: 2, capacityMax: 28, capacityMin: 17, settings: { duration: 120, minutes: 8 } });
            yield* sessions.create({ ...base, localDate: '2026-12-01', capacityMax: 15, fieldsPlanned: 1 });
            yield* decisions.decide({
                actionId: requiredId(row?.id),
                tgUserId: 42n,
                confirm: true,
                context: id =>
                    Effect.succeed({
                        communityId: id,
                        timezone: base.timezone,
                        group: Option.some({ chatId: -9510n, topicId: null }),
                        groupLocale: LocaleEnum.UK,
                        actorPersonId: null,
                        requester: 42n
                    })
            });
            const polls = recorder.calls.filter(call => call.method === 'sendPoll');
            expect(polls).toHaveLength(1);
            expect(polls[0]?.payload.question).toContain('2 поля');
        })
    );

    it.effect('stores the group and the topic of a poll, names them, and is refused when they changed', () =>
        recordTelegram(function* () {
            const decisionService = yield* DecisionService;

            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('tools-place'));
            yield* linkGroup(communityId, { chatId: -9501, title: 'Games', topicId: 7 });
            const { payload, tools } = yield* ask(communityId, 'propose_create_session', {
                localDate: '2026-12-04',
                localTime: '19:00',
                announce: true
            });
            const [row] = yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId));
            yield* linkGroup(communityId, { chatId: -9501, title: 'Games', topicId: 8 });
            const outcome = yield* decisionService.decide({
                actionId: requiredId(row?.id),
                tgUserId: 42n,
                confirm: true,
                context: id =>
                    Effect.succeed({
                        communityId: id,
                        timezone: 'Europe/Vienna',
                        group: Option.none(),
                        groupLocale: LocaleEnum.UK,
                        actorPersonId: null,
                        requester: 42n
                    })
            });

            const cancel = tools?.find(tool => tool.name === 'propose_cancel_session');
            expect(cancel).toMatchObject({
                inputSchema: {
                    properties: {
                        sessionId: { type: 'string' },
                        reason: { type: 'string', enum: ['weather', 'low_turnout', 'venue', 'holiday', 'organizer', 'other'] },
                        notify: { type: 'boolean' }
                    }
                }
            });
            expect(JSON.stringify(tools)).not.toContain('"$ref"');

            expect(payload).toMatchObject({ chatId: '-9501', topicId: 7, capacityMin: 10, capacityMax: 15 });
            expect(row?.summary).toContain('«Games» 🧵 7');
            expect(row?.summary).toContain('список гравців');
            expect(outcome).toMatchObject({ _tag: 'failed', failure: { code: 'preview_changed' } });
        })
    );
});
