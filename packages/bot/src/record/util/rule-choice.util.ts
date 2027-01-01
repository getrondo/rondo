import { isDefined } from '@rnw-community/shared';
import { DrawRuleEnum, WinRuleEnum, type GameSettingsSchema, LocaleEnum } from '@rondo/contracts';
import { gameRuleText, shorterMatches } from '@rondo/core';

import { recordText } from './record-text.util.ts';

interface RuleChoice {
    readonly title: string;
    readonly perRow: number;
    readonly options: readonly {
        readonly text: string;
        readonly isChosen: boolean;
        readonly patch: Partial<typeof GameSettingsSchema.Type>;
    }[];
}

interface RuleInput {
    readonly locale: LocaleEnum;
    readonly rules: typeof GameSettingsSchema.Type;
    readonly teamCount: number;
    readonly kind: string;
    readonly fields: number;
}

const drawState = ({ fields, teamCount, rules }: RuleInput) => {
    const required = fields >= 2 ? 6 : 4;
    const available = teamCount === 0 || teamCount >= required;
    const fallback = !available && rules.drawRule === DrawRuleEnum.BOTH_LEAVE;
    return { required, available, fallback, effective: fallback ? DrawRuleEnum.PLAYERS_DECIDE : rules.drawRule };
};

const rangeOf = (kind: string, duration: number) => (kind === 'm' ? { min: 1, max: duration } : { min: 20, max: 600 });

const prompt = (locale: LocaleEnum, kind: string, duration: number) => {
    const { min, max } = rangeOf(kind, duration);
    const setting = recordText(locale, kind === 'm' ? 'matchName' : 'durationName');
    return recordText(locale, 'chooseMinutes', { setting, min, max });
};

const tokenOf = ({ patch }: RuleChoice['options'][number], index: number) => {
    const value = patch.minutes ?? patch.duration;
    if (isDefined(value)) {
        return `v${value}`;
    }
    return 'twoMinutes' in patch ? 'whole' : String(index);
};

const choices = (input: RuleInput): RuleChoice | null => {
    const { locale, rules, teamCount, kind } = input;
    switch (kind) {
        case 'l': {
            const options = [...new Set([45, 60, 75, 90, 105, 120, 150, 180, rules.duration])]
                .toSorted((a, b) => a - b)
                .map(duration => ({
                    text: recordText(locale, 'minutes', { count: duration }),
                    isChosen: duration === rules.duration,
                    patch: { duration }
                }));
            return { title: prompt(locale, kind, rules.duration), perRow: 2, options };
        }
        case 'm': {
            const steps = [5, 6, 7, 8, 10, 12, 15];
            const whole = teamCount === 2 && !isDefined(rules.twoMinutes);
            if (!whole && !steps.includes(rules.minutes)) {
                steps.push(rules.minutes);
            }
            const options = [
                ...(teamCount === 2 ? [{ text: recordText(locale, 'whole'), isChosen: whole, patch: { twoMinutes: null } }] : []),
                ...steps
                    .toSorted((a, b) => a - b)
                    .map(minutes => ({
                        text: recordText(locale, 'minutes', { count: minutes }),
                        isChosen: !whole && rules.minutes === minutes,
                        patch: { minutes }
                    }))
            ];
            return { title: prompt(locale, kind, rules.duration), perRow: 2, options };
        }
        case 'g': {
            const options = [1, 2, 3, 5, null].map(goalLimit => ({
                text: `⚽ ${gameRuleText.goalsText(locale, goalLimit)}`,
                isChosen: goalLimit === rules.goalLimit,
                patch: { goalLimit }
            }));
            return { title: recordText(locale, 'chooseGoals'), perRow: 1, options };
        }
        case 'w': {
            const options = Object.values(WinRuleEnum).map(winRule => ({
                text: gameRuleText.winRuleNames[locale][winRule],
                isChosen: winRule === rules.winRule,
                patch: { winRule }
            }));
            return { title: recordText(locale, 'chooseWin'), perRow: 1, options };
        }
        case 'd': {
            const { required, available, fallback, effective } = drawState(input);
            const options = Object.values(DrawRuleEnum)
                .filter(rule => rule !== DrawRuleEnum.BOTH_LEAVE || available)
                .map(drawRule => ({
                    text:
                        drawRule === DrawRuleEnum.BOTH_LEAVE
                            ? recordText(locale, 'bothLeave', { count: required })
                            : gameRuleText.drawRuleNames[locale][drawRule],
                    isChosen: drawRule === effective,
                    patch: { drawRule }
                }));
            const title = fallback ? recordText(locale, 'unavailableDraw', { count: required }) : recordText(locale, 'chooseDraw');
            return { title, perRow: 1, options };
        }
        default: {
            return null;
        }
    }
};

const selected = (input: RuleInput, token: string | undefined) =>
    choices(input)?.options.find((option, index) => tokenOf(option, index) === token);

const numeric = (text: string) => /^([+-]?\d+(?:[.,]\d+)?)(?:\s*(?:хв|хвилин|мин|min|minutes?|minuten?))?$/iu.exec(text.trim())?.[1];

const readMinutes = (
    { locale, kind, duration }: { readonly locale: LocaleEnum; readonly kind: string; readonly duration: number },
    text: string
) => {
    const { min, max } = rangeOf(kind, duration);
    const value = Number(text.replace(',', '.'));
    if (/^\d+$/u.test(text) && value >= min && value <= max) {
        const patch = kind === 'm' ? { minutes: value } : { duration: value };
        return { patch, notice: null };
    }
    const low = { uk: 'замало', en: 'is too low', de: 'ist zu wenig' }[locale];
    const high = { uk: 'забагато', en: 'is too high', de: 'ist zu viel' }[locale];
    const setting = recordText(locale, kind === 'm' ? 'matchName' : 'durationName');
    const range = { uk: `Від ${min} до ${max}.`, en: `From ${min} to ${max}.`, de: `Von ${min} bis ${max}.` }[locale];
    const integer = { uk: 'Напиши ціле число.', en: 'Enter a whole number.', de: 'Gib eine ganze Zahl ein.' }[locale];
    const reason = value >= min && value <= max ? integer : `${text.slice(0, 20)} ${value < min ? low : high}.`;
    return { patch: null, notice: `${setting}: ${reason} ${range}` };
};

const label = (input: RuleInput) => {
    const { locale, rules, kind, teamCount } = input;
    const win = gameRuleText.winRuleNames[locale][rules.winRule];
    const { effective } = drawState(input);
    const draw = gameRuleText.drawRuleNames[locale][effective];
    switch (kind) {
        case 'l': {
            return recordText(locale, 'duration', { count: rules.duration });
        }
        case 'm': {
            return teamCount === 2 && !isDefined(rules.twoMinutes)
                ? recordText(locale, 'wholeMatch')
                : recordText(locale, 'matchTime', { count: rules.minutes });
        }
        case 'g': {
            return recordText(locale, 'goals', {
                limit: gameRuleText.goalsText(locale, rules.goalLimit).replace(/ (?:гола|голів|goals?|Tore?)$/u, '')
            });
        }
        case 'w': {
            if (rules.winRule === WinRuleEnum.TWO_IN_A_ROW || rules.winRule === WinRuleEnum.THREE_IN_A_ROW) {
                return win;
            }
            return recordText(locale, 'winRule', { rule: win });
        }
        default: {
            if (
                effective === DrawRuleEnum.SECOND_DRAW_LEAVES ||
                effective === DrawRuleEnum.UNTIL_LOSS ||
                (locale === LocaleEnum.DE && effective === DrawRuleEnum.LONGEST_LEAVES)
            ) {
                return draw;
            }
            const rule = draw.replace(/^\S+\s/u, '');
            return recordText(locale, 'drawRule', { rule: locale === LocaleEnum.DE ? rule : rule.toLowerCase() });
        }
    }
};
const receipt = (input: RuleInput, shortened: ReturnType<typeof shorterMatches>) => {
    const count = input.teamCount === 2 ? shortened?.twoMinutes : shortened?.minutes;
    return isDefined(count) ? recordText(input.locale, 'shortenedMatch', { count }) : `✓ ${label(input)}`;
};

const draftChange = (input: RuleInput, patch: Partial<typeof GameSettingsSchema.Type>) => {
    const change = isDefined(patch.duration) ? shorterMatches(input.rules, patch.duration) : null;
    const settings = { ...input.rules, ...patch, ...change };
    const notice = receipt({ ...input, rules: settings }, change);
    return { notice, settings, chosenRules: true };
};

export const ruleChoice = { draftChange, receipt, choices, readMinutes, label, numeric, tokenOf, selected };
