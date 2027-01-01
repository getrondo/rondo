import { type BoardViewSchema, DrawRuleEnum, WinRuleEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';

export const boardWith = (teams: number, rules: Partial<(typeof BoardViewSchema.Type)['rules']> = {}): typeof BoardViewSchema.Type => ({
    title: 'Fri 19:00',
    me: testId.person('p11'),
    isAdmin: false,
    teams: Array.from({ length: teams }, (_, index) => ({ ordinal: index + 1, badge: '⚽', name: `Team ${index + 1}` })),
    players: Array.from({ length: teams * 2 }, (_, index) => ({
        personId: testId.person(`p${Math.floor(index / 2) + 1}${(index % 2) + 1}`),
        name: `P${index}`,
        team: Math.floor(index / 2) + 1
    })),
    rules: { minutes: 7, goalLimit: 2, drawRule: DrawRuleEnum.PLAYERS_DECIDE, winRule: WinRuleEnum.WINNER_STAYS, fieldCount: 1, ...rules },
    entries: []
});
