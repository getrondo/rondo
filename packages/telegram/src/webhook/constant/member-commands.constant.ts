import type { LocaleEnum } from '@rondo/contracts';
import type { BotCommand } from 'grammy/types';

export const memberCommands: Readonly<Record<`${LocaleEnum}`, readonly BotCommand[]>> = {
    uk: [{ command: 'start', description: 'Що вміє бот' }],
    ru: [{ command: 'start', description: 'Что умеет бот' }]
};
