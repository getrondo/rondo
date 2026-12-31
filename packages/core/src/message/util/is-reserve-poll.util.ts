import type { TelegramMessageType } from '../type/telegram-message.type.ts';

export const isReservePoll = (poll: NonNullable<TelegramMessageType['poll']>): boolean =>
    /резерв/iu.test(poll.question) || /кто там/iu.test(poll.answers.join(' '));
