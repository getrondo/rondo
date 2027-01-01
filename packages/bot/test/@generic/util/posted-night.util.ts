import { isDefined } from '@rnw-community/shared';
import { CommunityService, GameRulesService } from '@rondo/core';
import { DbService, session } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { runTeamsTick } from '../../../src/update/task/run-teams-tick.task.ts';
import { testClock } from '../constant/test-clock.constant.ts';

import { adminNumbered } from './admin-numbered.util.ts';
import { conversation } from './conversation.util.ts';
import { gameGroup } from './game-group.util.ts';
import { matchNight } from './match-night.util.ts';

import type { DrawRuleEnum, LocaleEnum, WinRuleEnum } from '@rondo/contracts';
import type { TelegramRecorderInterface } from '@rondo/telegram/testing';

// A started game whose post the approver has allowed
export const postedNight = Effect.fn('test.postedNight')(function* (
    recorder: TelegramRecorderInterface,
    slug: string,
    {
        adminId,
        teams,
        fieldsPlanned = 1,
        groupLocale,
        rules
    }: {
        readonly adminId: number;
        readonly teams: number;
        readonly fieldsPlanned?: number;
        readonly groupLocale?: LocaleEnum;
        readonly rules?: { readonly winRule?: WinRuleEnum; readonly drawRule?: DrawRuleEnum };
    }
) {
    const groupChatId = -adminId * 10;
    const game = yield* matchNight(slug, { adminId, groupChatId, teams });
    if (isDefined(groupLocale)) {
        const community = yield* CommunityService;
        yield* community.setGroupLocale(game.communityId, groupLocale);
    }
    if (fieldsPlanned === 2) {
        const db = yield* DbService;
        yield* db.update(session).set({ fieldsPlanned }).where(eq(session.id, game.sessionId));
    }
    if (isDefined(rules)) {
        const service = yield* GameRulesService;
        yield* service.setRules({
            game: { id: game.sessionId, communityId: game.communityId, fieldsPlanned },
            teamCount: teams,
            patch: rules,
            actorPersonId: null
        });
    }
    const admin = conversation(recorder, adminNumbered(adminId));
    yield* runTeamsTick(DateTime.toDate(DateTime.makeUnsafe(testClock.kickOff + 90 * 60_000)));
    yield* admin.tap('✅ Надіслати в «Games»');

    return { ...game, admin, group: gameGroup(recorder, groupChatId), playerNumbered: (index: number) => adminId * 100 + index };
});
