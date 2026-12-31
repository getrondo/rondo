import { makeRecorder, recordingTest } from '@rondo/telegram/testing';
import * as Effect from 'effect/Effect';

export const helpedGroup = recordingTest(() => {
    const recorder = makeRecorder();
    const sentTo = (chatId: number, method: string) =>
        recorder.calls.filter(call => call.payload.chat_id === chatId && call.method === method).length;

    const untilSent = Effect.fn('test.untilSent')(function* (chatId: number, method: string) {
        while (sentTo(chatId, method) === 0) {
            yield* Effect.yieldNow;
        }
    });

    return { recorder, sentTo, untilSent };
});
