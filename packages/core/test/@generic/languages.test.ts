import { expect, it } from '@effect/vitest';
import { LocaleEnum } from '@rondo/contracts';

import { catalogue } from '../../src/@generic/constant/catalogue.constant.ts';
import { formatSessionLabel } from '../../src/@generic/util/format-session-label.util.ts';
import { actionWords } from '../../src/action/constant/action-words.constant.ts';
import { gameRuleText } from '../../src/session/util/game-rule-text.util.ts';
import { lineupWords } from '../../src/team/constant/lineup-words.constant.ts';

const forbidden = { uk: /[ыэъё]/iu, en: /\p{Script=Cyrillic}/u, de: /\p{Script=Cyrillic}/u };

it('uses the right script and a local weekday without shifting the game time', () => {
    const labels = { uk: 'Пт 27.11 19:30', en: 'Fri 27 Nov 19:30', de: 'Fr 27.11. 19:30' };
    for (const locale of Object.values(LocaleEnum)) {
        expect(formatSessionLabel(locale, { localDate: '2026-11-27', localTime: '19:30' })).toBe(labels[locale]);
        for (const entries of [catalogue, actionWords, lineupWords, gameRuleText.drawRuleNames, gameRuleText.winRuleNames]) {
            expect(Object.keys(entries[locale]).toSorted()).toEqual(Object.keys(entries.uk).toSorted());
            expect(Object.values(entries[locale]).join(' ')).not.toMatch(forbidden[locale]);
        }
    }
});
