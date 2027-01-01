import * as Effect from 'effect/Effect';

import { openOverview } from './open-overview.util.ts';

import type { conversation } from './conversation.util.ts';

export const openEditor = (admin: ReturnType<typeof conversation>) =>
    Effect.gen(function* () {
        yield* openOverview(admin);
        yield* admin.press(
            admin
                .screen()
                .buttons.flat()
                .find(button => /Змінити склади|Edit teams|Teams ändern/u.test(button.text))?.callback_data ?? 'm:gone'
        );
    });
