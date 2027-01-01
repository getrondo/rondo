import { TelegramAccountService, causeCodes, ResultService } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { GameListService } from '../../game/service/game-list.service.ts';
import { RecordPostService } from '../../record/service/record-post.service.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { TeamsTapInterface } from '../../@generic/interface/teams-tap.interface.ts';

export const resultTap = Effect.fn('Bot.resultTap')(function* (user: MenuUserInterface, tap: TeamsTapInterface, messageId: number) {
    const resultService = yield* ResultService;
    const telegramAccountService = yield* TelegramAccountService;
    const { gameCardPage } = yield* GameListService;
    const { refreshPost } = yield* RecordPostService;
    const { showScreen } = yield* PrivateChatService;

    const isChoosing = tap.args[0] === 'c';
    const winner = Number(tap.args[0]);
    const recorded = isChoosing
        ? true
        : yield* resultService
              .record({
                  communityId: user.communityId,
                  sessionId: tap.sessionId,
                  winner: winner > 0 ? winner : null,
                  actorPersonId: yield* telegramAccountService.personIdOf(user.tgUserId),
                  now: user.now,
                  squad: tap.args[1] ?? null
              })
              .pipe(
                  Effect.as(true),
                  Effect.catchTag('ActionFailedError', failure =>
                      failure.failure.code === 'squad_changed' ? Effect.succeed(false) : Effect.fail(failure)
                  )
              );
    const card = yield* gameCardPage(user, tap.sessionId, { page: 0, isChoosing });
    yield* showScreen(user.chatId, messageId, card);

    if (recorded && !isChoosing) {
        yield* refreshPost(tap.sessionId).pipe(
            Effect.catchCause(cause => Effect.logError('record_refresh_failed', causeCodes(cause), { sessionId: tap.sessionId }))
        );
    }

    return recorded ? Option.none<string>() : Option.some(teamsText(user.locale, 'squadChanged'));
});
