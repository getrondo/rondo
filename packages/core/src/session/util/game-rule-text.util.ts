import { isDefined } from '@rnw-community/shared';
import { type LocaleEnum, WinRuleEnum, type DrawRuleEnum, type GameSettingsSchema } from '@rondo/contracts';

const drawRuleNames: Readonly<Record<LocaleEnum, Readonly<Record<DrawRuleEnum, string>>>> = {
    uk: {
        players_decide: '✊ Камінь, ножиці, папір',
        until_loss: '♾ Грають далі ті самі',
        second_draw_leaves: '2️⃣ Іде, у кого 2 нічиї поспіль',
        longest_leaves: '⌛ Іде, хто довше на полі',
        penalties: '🥅 Пенальті',
        both_leave: '👋 Ідуть обидві'
    },
    en: {
        players_decide: '✊ Rock, paper, scissors',
        until_loss: '♾ Both stay on',
        second_draw_leaves: '2️⃣ Off after two draws in a row',
        longest_leaves: '⌛ Team on longest goes off',
        penalties: '🥅 Penalties',
        both_leave: '👋 Both go off'
    },
    de: {
        players_decide: '✊ Schere, Stein, Papier',
        until_loss: '♾ Beide bleiben',
        second_draw_leaves: '2️⃣ Raus nach zwei Remis in Folge',
        longest_leaves: '⌛ Wer länger spielt, geht raus',
        penalties: '🥅 Elfmeterschießen',
        both_leave: '👋 Beide gehen'
    }
};

const winRuleNames: Readonly<Record<LocaleEnum, Readonly<Record<WinRuleEnum, string>>>> = {
    uk: {
        winner_stays: 'Переможець лишається',
        two_in_a_row: 'Після 2 перемог поспіль — заміна',
        three_in_a_row: 'Після 3 перемог поспіль — заміна',
        round_robin: 'Кожен з кожним'
    },
    en: {
        winner_stays: 'Winner stays',
        two_in_a_row: 'Off after 2 straight wins',
        three_in_a_row: 'Off after 3 straight wins',
        round_robin: 'Round robin'
    },
    de: {
        winner_stays: 'Sieger bleibt',
        two_in_a_row: 'Nach 2 Siegen in Folge raus',
        three_in_a_row: 'Nach 3 Siegen in Folge raus',
        round_robin: 'Jeder gegen jeden'
    }
};

type Settings = typeof GameSettingsSchema.Type;

const goalsText = (locale: LocaleEnum, goals: number | null, compact = false): string => {
    if (!isDefined(goals)) {
        return { uk: 'без ліміту', en: 'no limit', de: 'ohne Limit' }[locale];
    }
    const one = new Intl.PluralRules(locale).select(goals) === 'one';
    return {
        uk: `до ${goals} ${one ? 'гола' : 'голів'}`,
        en: compact ? `first to ${goals}` : `first to ${goals} ${one ? 'goal' : 'goals'}`,
        de: `bis ${goals} ${one ? 'Tor' : 'Tore'}`
    }[locale];
};

const label = (locale: LocaleEnum, { duration, minutes, goalLimit, twoMinutes }: Settings, teamCount = 0) => {
    const unit = { uk: ' хв', en: '′', de: '′' }[locale];
    const name = { uk: 'матч', en: 'match', de: 'Match' }[locale];
    const match = teamCount === 2 && !isDefined(twoMinutes) ? '' : ` · ${name} ${minutes}′`;
    return `⚙️ ${duration}${unit}${match} · ${goalsText(locale, goalLimit, true)}`;
};

const rotation = (locale: LocaleEnum, { winRule, drawRule }: Settings) => {
    const win = winRuleNames[locale][winRule];
    return winRule === WinRuleEnum.ROUND_ROBIN ? win : `${win} · ${drawRuleNames[locale][drawRule]}`;
};

export const gameRuleText = { drawRuleNames, winRuleNames, goalsText, label, rotation };
