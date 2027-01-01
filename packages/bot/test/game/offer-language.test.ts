import { layer, expect } from '@effect/vitest';
import { LocaleEnum } from '@rondo/contracts';
import { quoted, TelegramAccountService } from '@rondo/core';
import { seedCommunity, seedConfig } from '@rondo/core/testing';
import { community, DbService, StoredLocaleEnum, telegramChat } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as TestClock from 'effect/testing/TestClock';

import { buttonBudget } from '../../src/@generic/util/button-budget.util.ts';
import { labelWidth } from '../../src/@generic/util/label-width.util.ts';
import { menuText } from '../../src/@generic/util/menu-text.util.ts';
import { runTeamsTick } from '../../src/update/task/run-teams-tick.task.ts';
import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { silentModel } from '../@generic/constant/silent-model.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { BotTestLayer } from '../@generic/layer/bot-test.layer.ts';
import { offerSeason } from '../@generic/util/offer-season.util.ts';

const longName = 'Riverside Football Club Friday Evening Training';

const cases = [
    {
        id: 8151,
        locale: LocaleEnum.UK,
        group: StoredLocaleEnum.EN,
        option: '✅ I’m in',
        heading: 'Звична гра.',
        manage: '⚙️ Керувати грою'
    },
    {
        id: 8152,
        locale: LocaleEnum.EN,
        group: StoredLocaleEnum.DE,
        option: '✅ Dabei',
        heading: 'Your usual game.',
        manage: '⚙️ Manage game'
    },
    {
        id: 8153,
        locale: LocaleEnum.DE,
        group: StoredLocaleEnum.UK,
        option: '✅ Граю',
        heading: 'Dein übliches Spiel.',
        manage: '⚙️ Spiel verwalten'
    }
] as const;

layer(BotTestLayer(silentModel), { timeout: 60_000 })('usual game offer languages', it => {
    it.effect('fits all offer buttons in three languages while previewing the poll in the group language', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const accounts = yield* TelegramAccountService;
            for (const { id, locale, group, option, heading, manage } of cases) {
                const { admin, communityId, polls } = yield* offerSeason(recorder, id);
                yield* accounts.chooseLanguage(BigInt(id), locale);
                yield* db.update(community).set({ name: longName, defaultLocale: group }).where(eq(community.id, communityId));
                yield* db.update(telegramChat).set({ title: longName }).where(eq(telegramChat.communityId, communityId));
                yield* TestClock.setTime(testClock.thursdayMorning);
                const now = yield* DateTime.nowAsDate;
                yield* runTeamsTick(now);
                expect(admin.screen().text).toContain(heading);
                expect(admin.screen().text).toContain(option);
                expect(admin.screen().text).toContain(`📤 ${quoted(locale, longName)}`);
                expect(admin.labels().slice(1)).toEqual([[menuText(locale, 'edit')], [menuText(locale, 'offerMute')]]);
                yield* admin.tap('✅');
                expect(polls()).toHaveLength(1);
                expect(polls()[0]?.payload.options).toContainEqual({ text: option });
                expect(admin.labels()).toEqual([[manage], [menuText(locale, 'home_')]]);
                expect(admin.screen().text).toContain(menuText(locale, 'created', { where: quoted(locale, longName) }));

                const second = yield* seedCommunity(seedConfig(`offer-language-${id}`));
                yield* seasonFixture.grantOrganizer(second.communityId, id);
                yield* TestClock.setTime(Date.parse('2026-11-29T09:00:00Z'));
                const next = yield* DateTime.nowAsDate;
                yield* runTeamsTick(next);
                expect(admin.labels()[2]?.[0]).toContain('…');
                yield* admin.tap(menuText(locale, 'offerMuteGroup', { group: '' }).trim());
                expect(admin.screen().text).toBe(menuText(locale, 'offerMutedGroup', { group: quoted(locale, longName) }));
                expect(admin.labels()).toEqual([[menuText(locale, 'offerResume')], [menuText(locale, 'home_')]]);
                yield* admin.tap('🏠');
                yield* admin.tap('🔔');
                expect(recorder.calls.findLast(call => call.method === 'answerCallbackQuery')?.payload.text).toBe(
                    menuText(locale, 'offerResumedGroup', { group: quoted(locale, longName) })
                );
            }
            const overflow = recorder.calls.flatMap(call =>
                recorded
                    .keyboardOf(call.payload.reply_markup)
                    .flatMap(row => row.filter(button => labelWidth(button.text) > buttonBudget(row.length)))
            );
            expect(overflow).toEqual([]);
        })
    );
});
