import { expect, it } from '@effect/vitest';
import { LocaleEnum } from '@rondo/contracts';
import { adminCommands, memberCommands } from '@rondo/telegram';

import { catalogue } from '../../src/@generic/constant/catalogue.constant.ts';
import { words } from '../../src/record/constant/words.constant.ts';
import { teamsTextDe } from '../../src/team/constant/teams-text-de.constant.ts';
import { teamsTextEn } from '../../src/team/constant/teams-text-en.constant.ts';
import { teamsTextUk } from '../../src/team/constant/teams-text-uk.constant.ts';

const teams = { uk: teamsTextUk, en: teamsTextEn, de: teamsTextDe };

const forbidden = { uk: /[ыэъё]/iu, en: /\p{Script=Cyrillic}/u, de: /\p{Script=Cyrillic}/u };

it('keeps all bot catalogues complete, with matching placeholders and scripts', () => {
    for (const entries of [catalogue, words, teams]) {
        const original = new Map(Object.entries(entries.uk));
        for (const locale of Object.values(LocaleEnum)) {
            const translated = Object.entries(entries[locale]);
            expect(translated.map(([key]) => key).toSorted()).toEqual([...original.keys()].toSorted());
            for (const [key, value] of translated) {
                expect(value).not.toMatch(forbidden[locale]);
                expect(value.match(/\{\w+\}/gu)?.toSorted()).toEqual(
                    original
                        .get(key)
                        ?.match(/\{\w+\}/gu)
                        ?.toSorted()
                );
            }
        }
    }
    for (const commands of [adminCommands, memberCommands]) {
        for (const locale of Object.values(LocaleEnum)) {
            expect(commands[locale].map(entry => entry.command)).toContain('language');
            expect(commands[locale].map(entry => entry.description).join(' ')).not.toMatch(forbidden[locale]);
        }
    }
});
