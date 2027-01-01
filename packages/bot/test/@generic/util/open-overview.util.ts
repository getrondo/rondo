import * as Effect from 'effect/Effect';

import type { conversation } from './conversation.util.ts';

export const openOverview = (admin: ReturnType<typeof conversation>) =>
    Effect.gen(function* () {
        yield* admin.type('/games');
        yield* admin.tap('19:00');
        yield* admin.press(
            admin
                .screen()
                .buttons.flat()
                .find(button => /Склад|Teams/u.test(button.text))?.callback_data ?? 'm:gone'
        );
    });
