export const drawRules = ['players_decide', 'until_loss', 'second_draw_leaves', 'longest_leaves', 'penalties', 'both_leave'] as const;

export type DrawRule = (typeof drawRules)[number];

export interface GameRules {
    readonly minutes: number;
    readonly goalLimit: number | null;
    readonly drawRule: DrawRule;
    readonly fieldCount: number;
}
