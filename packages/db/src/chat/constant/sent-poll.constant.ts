import { gt } from 'drizzle-orm';

import { telegramPoll } from '../table/telegram-poll.table.ts';

export const sentPoll = gt(telegramPoll.messageId, 0);
