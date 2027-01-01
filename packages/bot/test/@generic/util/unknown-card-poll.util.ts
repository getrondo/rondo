import * as Effect from 'effect/Effect';

import { walkManual } from './walk-manual.util.ts';

import type { conversation } from './conversation.util.ts';
import type { TelegramRecorderInterface } from '@rondo/telegram/testing';

export const unknownCardPoll = (recorder: TelegramRecorderInterface, admin: ReturnType<typeof conversation>) =>
    Effect.gen(function* () {
        yield* walkManual(admin, ['🛠 З нуля', 'Сб 28.11', 'Park Field', '18:30', 'Макс. 18', '💾 Зберегти без опитування']);
        yield* admin.tap('📣 Надіслати в «Games»');
        recorder.failures.set('sendPoll', new Error('socket hang up'));
        yield* admin.tap('✅ Надіслати в «Games»');
        recorder.failures.delete('sendPoll');
    });
