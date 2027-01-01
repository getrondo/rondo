import { DrawRuleEnum, PersonIdSchema, WinRuleEnum, type BoardViewSchema } from '@rondo/contracts';

const teams = [
    { ordinal: 1, badge: '🔴', name: 'Червоні' },
    { ordinal: 2, badge: '🟢', name: 'Зелені' },
    { ordinal: 3, badge: '🔵', name: 'Сині' },
    { ordinal: 4, badge: '⚪', name: 'Білі' },
    { ordinal: 5, badge: '🟡', name: 'Жовті' }
];

export function sampleBoard(count: number): typeof BoardViewSchema.Type {
    const selected = teams.slice(0, count);
    return {
        title: 'Демо',
        me: PersonIdSchema.make('demo-1'),
        isAdmin: false,
        teams: selected,
        players: selected.flatMap(({ ordinal }) =>
            Array.from({ length: 5 }, (_, index) => {
                const number = (ordinal - 1) * 5 + index + 1;
                // The first reserve replaces number 5, just as number 16 did in the three-team story
                const shirt = number === 5 ? count * 5 + 1 : number;
                return { personId: PersonIdSchema.make(`demo-${number}`), name: `№${shirt}`, team: ordinal };
            })
        ),
        rules: { minutes: 7, goalLimit: 2, drawRule: DrawRuleEnum.PLAYERS_DECIDE, winRule: WinRuleEnum.WINNER_STAYS, fieldCount: 1 },
        entries: []
    };
}
