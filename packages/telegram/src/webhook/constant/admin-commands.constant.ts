import type { LocaleEnum } from '@rondo/contracts';
import type { BotCommand } from 'grammy/types';

export const adminCommands: Readonly<Record<LocaleEnum, readonly BotCommand[]>> = {
    uk: [
        { command: 'newgame', description: 'Нова гра' },
        { command: 'games', description: 'Ігри' },
        { command: 'menu', description: 'Меню' },
        { command: 'start', description: 'Почати' },
        { command: 'language', description: 'Мова' },
        { command: 'reset', description: 'Почати розмову з асистентом заново' }
    ],
    en: [
        { command: 'newgame', description: 'New game' },
        { command: 'games', description: 'Games' },
        { command: 'menu', description: 'Menu' },
        { command: 'start', description: 'Start' },
        { command: 'language', description: 'Language' },
        { command: 'reset', description: 'Restart the assistant chat' }
    ],
    de: [
        { command: 'newgame', description: 'Neues Spiel' },
        { command: 'games', description: 'Spiele' },
        { command: 'menu', description: 'Menü' },
        { command: 'start', description: 'Start' },
        { command: 'language', description: 'Sprache' },
        { command: 'reset', description: 'Chat mit dem Assistenten neu starten' }
    ]
};
