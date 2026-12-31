import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { toShortId } from '../utils/to-short-id.util';

import type { GameLinkSchema } from '@rondo/contracts';

const query = (link: typeof GameLinkSchema.Type) => new URLSearchParams(link).toString();

const text = (name: string) => Config.option(Config.String(name)).pipe(Effect.orElseSucceed(() => Option.none<string>()));

// A private chat opens the page itself
export const boardPageOf = (sessionId: string) =>
    text('VERCEL_PROJECT_PRODUCTION_URL').pipe(
        Effect.map(found =>
            Option.match(found, {
                onNone: () => null,
                onSome: host => `https://${host}/game?${query({ g: toShortId(sessionId) })}`
            })
        )
    );

// A group can only link to the bot's main app, which exists once it is switched on in BotFather
export const boardLinkOf = (sessionId: string) =>
    text('TELEGRAM_BOARD_LINK').pipe(
        Effect.map(found =>
            Option.match(found, {
                onNone: () => null,
                onSome: bot => `${bot}?${query({ startapp: toShortId(sessionId) })}`
            })
        )
    );
