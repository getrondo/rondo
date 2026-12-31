import type { LocaleEnum } from '@rondo/contracts';

export const lineupWords: Readonly<
    Record<
        `${LocaleEnum}`,
        {
            readonly title: string;
            readonly updated: string;
            readonly fromLosers: string;
            readonly friend: string;
            readonly guest: string;
            readonly team: string;
        }
    >
> = {
    uk: {
        title: 'Склади',
        updated: 'Оновлені склади',
        fromLosers: 'з команди, що програла',
        friend: 'друг',
        guest: 'гість',
        team: 'Команда'
    },
    ru: { title: 'Составы', updated: 'Обновлённые составы', fromLosers: 'от проигравших', friend: 'друг', guest: 'гость', team: 'Команда' }
};
