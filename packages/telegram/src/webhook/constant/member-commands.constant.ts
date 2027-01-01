import type { LocaleEnum } from '@rondo/contracts';
import type { BotCommand } from 'grammy/types';

export const memberCommands: Readonly<Record<LocaleEnum, readonly BotCommand[]>> = {
    uk: [
        { command: 'start', description: 'Що вміє бот' },
        { command: 'language', description: 'Мова' }
    ],
    en: [
        { command: 'start', description: 'What the bot can do' },
        { command: 'language', description: 'Language' }
    ],
    de: [
        { command: 'start', description: 'Was der Bot kann' },
        { command: 'language', description: 'Sprache' }
    ]
};
