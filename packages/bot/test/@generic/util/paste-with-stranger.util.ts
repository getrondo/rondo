import * as Effect from 'effect/Effect';

import { buttonData } from './button-data.util.ts';
import { openEditor } from './open-editor.util.ts';

import type { conversation } from './conversation.util.ts';

// A pasted list with a name nobody has, answered with the «add as guests» button
export const pasteWithStranger = (admin: ReturnType<typeof conversation>) =>
    Effect.gen(function* () {
        yield* openEditor(admin);
        yield* admin.type('🔴 Andriy, Bohdan, Stranger\n🔵 Hryhoriy, Dmytro, Yevhen');

        return buttonData(admin.screen(), '➕ Додати як гостей');
    });
