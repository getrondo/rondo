import { DrawRuleEnum, LocaleEnum, PersonIdSchema, WinRuleEnum, type BoardViewSchema } from '@rondo/contracts';

import { reserveNumber } from './reserve-number.util.ts';
import { shirtNumber } from './shirt-number.util.ts';
import { teamNames } from './team-names.util.ts';

const badges = ['🔴', '🟢', '🔵', '⚪', '🟡'] as const;

export function sampleBoard(count: number, locale = LocaleEnum.UK): typeof BoardViewSchema.Type {
    const names = teamNames(locale);
    const selected = badges.slice(0, count).map((badge, index) => ({ ordinal: index + 1, badge, name: names[index] ?? badge }));
    return {
        title: locale === LocaleEnum.UK ? 'Демо' : 'Demo',
        me: PersonIdSchema.make('demo-1'),
        isAdmin: false,
        teams: selected,
        players: selected.flatMap(({ ordinal }) =>
            Array.from({ length: 5 }, (_, index) => {
                const number = (ordinal - 1) * 5 + index + 1;
                const shirt = number === 5 ? reserveNumber(count) : number;
                return { personId: PersonIdSchema.make(`demo-${number}`), name: shirtNumber(locale, shirt), team: ordinal };
            })
        ),
        rules: { minutes: 7, goalLimit: 2, drawRule: DrawRuleEnum.PLAYERS_DECIDE, winRule: WinRuleEnum.WINNER_STAYS, fieldCount: 1 },
        entries: []
    };
}
