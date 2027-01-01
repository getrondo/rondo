import { layer, expect } from '@effect/vitest';
import { DbService, telegramPoll } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import * as Effect from 'effect/Effect';
import * as Tracer from 'effect/Tracer';

import { TeamRosterService } from '../../src/team/service/team-roster.service.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { buttonData } from '../@generic/util/button-data.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { draftTeams } from '../@generic/util/draft-teams.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('teams editor reads', it => {
    it.effect('loads team inputs once for a shuffle', () =>
        recordTelegram(function* ({ recorder }) {
            yield* teamsGame('teams-load', { groupChatId: -3871, adminId: 3871, players: 16 });
            const admin = conversation(recorder, adminNumbered(3871));
            yield* openEditor(admin);
            let loads = 0;
            let statements = 0;
            const tracer = Tracer.make({
                span: options => {
                    if (options.name === 'TeamInputService.load') {
                        loads += 1;
                    }
                    if (options.kind === 'client') {
                        statements += 1;
                    }

                    return new Tracer.NativeSpan(options);
                }
            });
            yield* admin.tap('🔀 Перемішати').pipe(Effect.withTracer(tracer));

            expect(statements).toBeGreaterThan(0);
            expect(statements).toBeLessThanOrEqual(60);
            expect(loads).toBe(1);
        })
    );

    it.effect.each([
        { button: 'current', adminId: 3875 },
        { button: 'outdated', adminId: 3876 }
    ] as const)('removes a player who withdrew before the $button shuffle button locked the draft', ({ button, adminId }) =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const pollId = `teams-withdraw-${button}`;
            const { sessionId } = yield* teamsGame(pollId, { groupChatId: -adminId, adminId, players: 16 });
            yield* db.insert(telegramPoll).values({ pollId, chatId: BigInt(-adminId), messageId: 1, sessionId, options: ['in', 'out'] });
            const admin = conversation(recorder, adminNumbered(adminId));
            yield* openEditor(admin);
            const shuffle = buttonData(admin.screen(), '🔀 Перемішати');
            if (button === 'outdated') {
                // Two changes take the captured tap past the repeat check
                yield* admin.tap('🔀 Перемішати');
                yield* admin.tap('🔀 Перемішати');
            }

            expect(admin.labels().flat()).toContain('Bohdan');
            const before = yield* draftTeams(sessionId);
            const withdraw = Effect.gen(function* () {
                yield* deliver({
                    poll_answer: {
                        poll_id: pollId,
                        user: { id: adminId * 100 + 1, is_bot: false, first_name: 'Bohdan' },
                        option_ids: [1],
                        option_persistent_ids: []
                    }
                });
                expect((yield* draftTeams(sessionId)).row.version).toBe(before.row.version);
            });
            const services = yield* Effect.context<Effect.Services<typeof withdraw>>();
            yield* admin.press(shuffle).pipe(
                Effect.updateService(TeamRosterService, roster => ({
                    ...roster,
                    applyChange: input => withdraw.pipe(Effect.provide(services), Effect.orDie, Effect.andThen(roster.applyChange(input)))
                }))
            );

            const after = yield* draftTeams(sessionId);
            if (button === 'outdated') {
                expect(admin.screen().text).toContain('Склади змінив інший адмін');
            }
            expect(admin.labels().flat()).not.toContain('?');
            expect(admin.labels().flat()).not.toContain('Bohdan');
            expect([...after.teams.flat(), ...after.pending]).not.toContain('Bohdan');
        })
    );

    it.effect('shows guests added by another admin between opening the view and locking the draft', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId, sessionId } = yield* teamsGame('teams-competing', { groupChatId: -3872, adminId: 3872, players: 16 });
            yield* seasonFixture.grantOrganizer(communityId, 3873);
            const admin = conversation(recorder, adminNumbered(3872));
            const other = conversation(recorder, adminNumbered(3873));
            yield* openEditor(admin);
            yield* openEditor(other);
            yield* other.tap('Bohdan');
            yield* other.tap('➕ Гість від');
            const before = yield* draftTeams(sessionId);
            const add = other.tap('+2');
            const services = yield* Effect.context<Effect.Services<typeof add>>();

            yield* admin.tap('🔀 Перемішати').pipe(
                Effect.updateService(TeamRosterService, roster => ({
                    ...roster,
                    applyChange: input => add.pipe(Effect.provide(services), Effect.orDie, Effect.andThen(roster.applyChange(input)))
                }))
            );

            const after = yield* draftTeams(sessionId);
            expect(after.row.version).toBe(before.row.version + 1);
            expect(admin.screen().text).toContain('Склади змінив інший адмін');
            expect(admin.labels().flat()).toContain('Bohdan +2');
            expect(other.labels().flat()).toContain('Bohdan +2');
        })
    );
});
