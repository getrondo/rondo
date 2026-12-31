import type { LocaleEnum } from '@rondo/contracts';
import type { BotCommand } from 'grammy/types';

export const adminCommands: Readonly<Record<`${LocaleEnum}`, readonly BotCommand[]>> = {
    uk: [
        { command: 'newgame', description: 'Нова гра' },
        { command: 'games', description: 'Ігри' },
        { command: 'menu', description: 'Меню' },
        { command: 'start', description: 'Почати' },
        { command: 'reset', description: 'Почати розмову з асистентом заново' }
    ],
    ru: [
        { command: 'newgame', description: 'Новая игра' },
        { command: 'games', description: 'Игры' },
        { command: 'menu', description: 'Меню' },
        { command: 'start', description: 'Начать' },
        { command: 'reset', description: 'Начать разговор с ассистентом заново' }
    ]
};
