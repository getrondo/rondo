import { isEmptyString } from '@rnw-community/shared';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { toShortId } from './to-short-id.util.ts';

import type { GameLinkSchema, SessionIdType } from '@rondo/contracts';

// A group can only link to the bot's main app once it is switched on in BotFather
export const boardLinkOf = Effect.fn('Core.boardLinkOf')(function* (sessionId: SessionIdType) {
    const bot = yield* Config.option(Config.String('TELEGRAM_BOARD_LINK')).pipe(Effect.orElseSucceed(() => Option.none<string>()));
    if (Option.isNone(bot) || isEmptyString(bot.value.trim())) {
        return null;
    }
    const link: typeof GameLinkSchema.Type = { startapp: toShortId(sessionId) };

    return `${bot.value}?${new URLSearchParams(link).toString()}`;
});
