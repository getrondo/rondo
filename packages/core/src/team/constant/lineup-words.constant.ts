import type { LocaleEnum } from '@rondo/contracts';

export const lineupWords: Readonly<
    Record<
        LocaleEnum,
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
    en: { title: 'Teams', updated: 'Updated teams', fromLosers: 'from the losing team', friend: 'friend', guest: 'guest', team: 'Team' },
    de: { title: 'Teams', updated: 'Neue Teams', fromLosers: 'vom Verliererteam', friend: 'Freund', guest: 'Gast', team: 'Team' }
};
