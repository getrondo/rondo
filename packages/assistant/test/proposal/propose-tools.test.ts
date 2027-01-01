import { expect, layer } from '@effect/vitest';
import { type CommunityIdType, LocaleEnum, MembershipStatusEnum } from '@rondo/contracts';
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

    return { kind: row?.kind, payload: row?.payload, tools: model.doGenerateCalls[0]?.tools };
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
