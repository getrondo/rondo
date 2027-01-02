import { useLingui } from '@lingui/react/macro';
import { resolveLocale } from '@rondo/contracts';
import { useMemo } from 'react';

import { shirtNumber } from '../util/shirt-number.util.ts';
import { teamNames } from '../util/team-names.util.ts';

export function usePhoneWords() {
    const { i18n, t } = useLingui();
    const locale = resolveLocale(i18n.locale);
    return useMemo(
        () => ({
            teams: teamNames(locale),
            scorer: shirtNumber(locale, 16),
            passer: shirtNumber(locale, 2),
            message: t`Повідомлення`,
            question: t`Хто грає?`,
            date: t`П’ятниця · 19:00`,
            yes: t`Граю`,
            no: t`Не граю`,
            time: t`Час · 00:00`,
            newMatch: t`Новий матч`,
            goal: t`Гол`,
            assist: t`Пас`,
            waiting: t`№16 у резерві`,
            again: t`Граємо далі!`,
            celebration: t`Гооол!`,
            reply: t`Я в грі!`
        }),
        [locale, t]
    );
}
