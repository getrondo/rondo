import { ResultService } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { gameCardPage } from '../games.screen';
import { refreshPost } from '../record/deliver-post';
import { showScreen } from '../show-screen';

import { teamsText } from './teams-text';
import { actorOf } from './teams-view';

import type { MenuUser } from '../screen.interface';
import type { TeamsTap } from './teams-callback';

export const resultTap = Effect.fn('Bot.teamsResult')(function* (user: MenuUser, tap: TeamsTap, messageId: number) {
    const resultService = yield* ResultService;

    const isChoosing = tap.args[0] === 'c';
    const winner = Number(tap.args[0]);
    const recorded = isChoosing
        ? true
        : yield* resultService
              .record({
                  communityId: user.communityId,
                  sessionId: tap.sessionId,
                  winner: winner > 0 ? winner : null,
                  actorPersonId: yield* actorOf(user),
                  now: user.now,
                  squad: tap.args[1] ?? null
              })
              .pipe(
                  Effect.as(true),
                  Effect.catchTag('ActionFailedError', failure =>
                      failure.failure.code === 'squad_changed' ? Effect.succeed(false) : Effect.fail(failure)
                  )
              );
    const card = yield* gameCardPage(user, tap.sessionId, null, { page: 0, isChoosing });
    yield* showScreen(user.chatId, messageId, card);

    if (recorded && !isChoosing) {
        yield* refreshPost(tap.sessionId).pipe(Effect.catchCause(cause => Effect.logError('[record] post not refreshed', cause)));
    }

    return recorded ? Option.none<string>() : Option.some(teamsText(user.locale, 'squadChanged'));
});
