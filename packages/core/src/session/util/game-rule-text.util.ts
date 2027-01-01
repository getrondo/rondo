import { isDefined } from '@rnw-community/shared';
import { LocaleEnum, WinRuleEnum, type DrawRuleEnum, type GameSettingsSchema } from '@rondo/contracts';

const drawRuleNames: Readonly<Record<LocaleEnum, Readonly<Record<DrawRuleEnum, string>>>> = {
    uk: {
        players_decide: '✊ Камінь, ножиці, папір',
        until_loss: '♾ Грають далі ті самі',
        second_draw_leaves: '2️⃣ Іде, у кого 2 нічиї поспіль',
        longest_leaves: '⌛ Іде, хто довше на полі',
        penalties: '🥅 Пенальті',
        both_leave: '👋 Ідуть обидві'
    },
    ru: {
        players_decide: '✊ Камень, ножницы, бумага',
        until_loss: '♾ Играют до поражения',
        second_draw_leaves: '2️⃣ У кого 2 ничьи, уходит',
        longest_leaves: '⌛ Уходит, кто дольше играл',
        penalties: '🥅 Пенальти',
        both_leave: '👋 Уходят обе'
    }
};

const winRuleNames: Readonly<Record<LocaleEnum, Readonly<Record<WinRuleEnum, string>>>> = {
    uk: {
        winner_stays: 'Переможець лишається',
        two_in_a_row: 'Після 2 перемог поспіль — заміна',
        three_in_a_row: 'Після 3 перемог поспіль — заміна',
        round_robin: 'Кожен з кожним'
    },
    ru: {
        winner_stays: 'Победитель остаётся',
        two_in_a_row: 'До 2 побед подряд',
        three_in_a_row: 'До 3 побед подряд',
        round_robin: 'Каждый с каждым'
    }
};

type Settings = typeof GameSettingsSchema.Type;

const goalsText = (locale: LocaleEnum, goals: number | null): string => {
    if (!isDefined(goals)) {
        return locale === LocaleEnum.UK ? 'без ліміту' : 'без лимита';
    }
    const plural = locale === LocaleEnum.UK ? 'голів' : 'голов';
    return goals === 1 ? 'до 1 гола' : `до ${goals} ${plural}`;
};

const label = (locale: LocaleEnum, { duration, minutes, goalLimit, twoMinutes }: Settings, teamCount = 0) => {
    const unit = locale === LocaleEnum.UK ? 'хв' : 'мин';
    const match = teamCount === 2 && !isDefined(twoMinutes) ? '' : ` · матч ${minutes}′`;
    return `⚙️ ${duration} ${unit}${match} · ${goalsText(locale, goalLimit)}`;
};

const rotation = (locale: LocaleEnum, { winRule, drawRule }: Settings) => {
    const win = winRuleNames[locale][winRule];
    return winRule === WinRuleEnum.ROUND_ROBIN ? win : `${win} · ${drawRuleNames[locale][drawRule]}`;
};

export const gameRuleText = { drawRuleNames, winRuleNames, goalsText, label, rotation };
