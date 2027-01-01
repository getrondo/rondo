import { layer, expect } from '@effect/vitest';
import { DbService, signup, teamDraft } from '@rondo/db';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import { and, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { proposeTeamsFor } from '../../src/team/handler/propose-teams-for.handler.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { draftTeams } from '../@generic/util/draft-teams.util.ts';
import { guestSignups } from '../@generic/util/guest-signups.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { openOverview } from '../@generic/util/open-overview.util.ts';
import { pasteWithStranger } from '../@generic/util/paste-with-stranger.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('team draft recovery', it => {
    it.effect('offers a rebuild only for the unreadable draft version the admin saw', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId, sessionId } = yield* teamsGame('draft-recovery', { groupChatId: -3960, adminId: 396, players: 10 });
            const admin = conversation(recorder, 396);
            const state = { obsolete: 'private value' };
            yield* db.insert(teamDraft).values({ communityId, sessionId, version: 7, state });
            yield* openOverview(admin);
            const warning = admin.screen();
            expect(warning.text).toContain('Не вдалося прочитати чернетку');
            expect(warning.text).not.toContain('private value');
            const due = yield* proposeTeamsFor(
                { id: sessionId, communityId, startsAt: new Date('2026-11-27T18:00:00Z') },
                new Date('2026-11-27T17:00:00Z')
            );
            expect(due).toBe('skipped');
            const stored = db.select().from(teamDraft).where(eq(teamDraft.sessionId, sessionId));
            expect(yield* stored).toMatchObject([{ version: 7, state }]);

            yield* db
                .update(teamDraft)
                .set({ version: 8, state: sql`'null'::jsonb` })
                .where(eq(teamDraft.sessionId, sessionId));
            yield* admin.tapOn(warning, 'Зібрати склади заново');
            expect(yield* stored).toMatchObject([{ version: 8, state: null }]);
            yield* admin.tap('Зібрати склади заново');
            const rebuilt = yield* draftTeams(sessionId);
            expect(rebuilt.teams.flat()).toHaveLength(10);
            expect(yield* stored).toMatchObject([{ version: 9 }]);
            yield* admin.tapOn(warning, 'Зібрати склади заново');
            expect(yield* draftTeams(sessionId)).toEqual(rebuilt);
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('offers a rebuild on a repeated guest message without adding the guests again', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* teamsGame('draft-guest-retry', { groupChatId: -3961, adminId: 3961, players: 10 });
            const admin = conversation(recorder, 3961);
            yield* openEditor(admin);
            const input = admin.type('Bohdan +2');
            recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden', { error_code: 403 }));
            const failed = yield* Effect.exit(input);
            recorder.failures.delete('sendMessage');
            expect(failed._tag).toBe('Failure');

            const guests = db
                .select({ id: signup.id })
                .from(signup)
                .where(and(eq(signup.sessionId, sessionId), eq(signup.isGuest, true)))
                .orderBy(signup.id);
            const saved = yield* guests;
            expect(saved).toHaveLength(2);
            const state = { obsolete: 'private value' };
            yield* db.update(teamDraft).set({ state }).where(eq(teamDraft.sessionId, sessionId));
            yield* input;

            expect(admin.screen().text).toContain('Не вдалося прочитати чернетку');
            expect(yield* db.select({ state: teamDraft.state }).from(teamDraft).where(eq(teamDraft.sessionId, sessionId))).toEqual([
                { state }
            ]);
            yield* admin.tap('Зібрати склади заново');
            expect((yield* draftTeams(sessionId)).teams.flat()).toHaveLength(12);
            expect(yield* guests).toEqual(saved);
        })
    );

    it.effect('offers a rebuild and rolls back guests when a paste answer finds an unreadable draft', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* teamsGame('draft-paste-retry', { groupChatId: -3962, adminId: 3962, players: 10 });
            const admin = conversation(recorder, 3962);
            const add = yield* pasteWithStranger(admin);
            const state = { obsolete: 'private value' };
            yield* db.update(teamDraft).set({ state }).where(eq(teamDraft.sessionId, sessionId));
            yield* admin.press(add);

            expect(admin.screen().text).toContain('Не вдалося прочитати чернетку');
            expect(yield* guestSignups(sessionId)).toEqual([]);
            expect(yield* db.select({ state: teamDraft.state }).from(teamDraft).where(eq(teamDraft.sessionId, sessionId))).toEqual([
                { state }
            ]);
            yield* admin.tap('Зібрати склади заново');
            expect((yield* draftTeams(sessionId)).teams.flat()).toHaveLength(10);
        })
    );
});
