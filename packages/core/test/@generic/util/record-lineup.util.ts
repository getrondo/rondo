import { isDefined } from '@rnw-community/shared';
import { makeRecorder, recordingTest } from '@rondo/telegram/testing';

export const recordLineup = recordingTest(() => {
    const blocked = new Map<number, Error>();
    let messageId = 50_000;
    const recorder = makeRecorder((method, payload) => {
        const failure = blocked.get(Number(payload.chat_id));

        if (isDefined(failure)) {
            throw failure;
        }

        messageId += 1;

        return method === 'sendMessage' ? { message_id: messageId, date: 0, chat: { id: payload.chat_id, type: 'supergroup' } } : true;
    });
    const sendsTo = (chatId: number) => recorder.calls.filter(call => call.payload.chat_id === chatId).map(call => call.method);

    return { recorder, blocked, sendsTo };
});
