import { isDefined } from '@rnw-community/shared';
import { type SessionIdType, type LocaleEnum, DrawRuleEnum } from '@rondo/contracts';
import { GameRecordService, TelegramAccountService, SessionService, chunks, countOf } from '@rondo/core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { buttonBudget } from '../../@generic/util/button-budget.util.ts';
import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';
import { BoardService } from '../../board/service/board.service.ts';
import { backRow } from '../util/back-row.util.ts';
import { choiceButton } from '../util/choice-button.util.ts';
import { recordText } from '../util/record-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { RecordKeyType } from '../type/record-key.type.ts';
import type { GameRulesType } from '@rondo/board';

const minuteSteps = [5, 6, 7, 8, 10, 12, 15];

const goalSteps = [1, 2, 3, 5, null];

const settingsRow = (user: MenuUserInterface, sessionId: SessionIdType, hasStarted: boolean): ScreenInterface['keyboard'][number] => [
    ...(hasStarted
        ? [
              {
                  text: recordText(user.locale, 'post', { where: '…' }).replace(/ «…»$/u, ''),
                  callback_data: menuCallback.build('rp', toShortId(sessionId))
              }
          ]
        : []),
    { text: recordText(user.locale, 'rules'), callback_data: menuCallback.build('rr', toShortId(sessionId)) }
];

const goalsText = (locale: `${LocaleEnum}`, goals: number | null): string =>
    isDefined(goals) ? recordText(locale, 'goalLimit', { count: goals }) : recordText(locale, 'noLimit');

interface RuleChoice {
    readonly title: RecordKeyType;
    readonly perRow: number;
    readonly options: readonly { readonly text: string; readonly isChosen: boolean; readonly rules: GameRulesType }[];
}

const drawRuleNames: Readonly<Record<`${LocaleEnum}`, Readonly<Record<`${DrawRuleEnum}`, string>>>> = {
    uk: {
        players_decide: '✊ Камінь, ножиці, папір',
        until_loss: '♾ Грають, доки хтось не програє',
        second_draw_leaves: '2️⃣ Друга нічия поспіль — команда йде',
        longest_leaves: '⌛ Іде, хто довше на полі',
        penalties: '🥅 Пенальті',
        both_leave: '👋 Ідуть обидві'
    },
    ru: {
        players_decide: '✊ Камень, ножницы, бумага',
        until_loss: '♾ Играют, пока кто-то не проиграет',
        second_draw_leaves: '2️⃣ Вторая ничья подряд — команда уходит',
        longest_leaves: '⌛ Уходит, кто дольше на поле',
        penalties: '🥅 Пенальти',
        both_leave: '👋 Уходят обе'
    }
};

const drawRuleName = (locale: `${LocaleEnum}`, rule: `${DrawRuleEnum}`): string => drawRuleNames[locale][rule];

const choiceOf = ({
    locale,
    kind,
    rules,
    teamCount
}: {
    readonly locale: `${LocaleEnum}`;
    readonly kind: string;
    readonly rules: GameRulesType;
    readonly teamCount: number;
}): RuleChoice | null => {
    switch (kind) {
        case 'm': {
            const options = minuteSteps.map(minutes => ({
                text: recordText(locale, 'minutes', { count: minutes }),
                isChosen: minutes === rules.minutes,
                rules: { ...rules, minutes }
            }));

            return { title: 'chooseMinutes', perRow: 3, options };
        }
        case 'g': {
            const options = goalSteps.map(goalLimit => ({
                text: goalsText(locale, goalLimit),
                isChosen: goalLimit === rules.goalLimit,
                rules: { ...rules, goalLimit }
            }));

            return { title: 'chooseGoals', perRow: 2, options };
        }
        case 'd': {
            const drawRules: readonly `${DrawRuleEnum}`[] = Object.values(DrawRuleEnum);
            const options = drawRules
                .filter(rule => rule !== 'both_leave' || teamCount > 3)
                .map(drawRule => ({
                    text: drawRuleName(locale, drawRule),
                    isChosen: drawRule === rules.drawRule,
                    rules: { ...rules, drawRule }
                }));

            return { title: 'chooseDraw', perRow: 1, options };
        }
        default: {
            return null;
        }
    }
};

export class RecordMenuService extends Context.Service<RecordMenuService>()('@rondo/bot/RecordMenuService', {
    make: Effect.gen(function* () {
        const gameRecordService = yield* GameRecordService;
        const telegramAccountService = yield* TelegramAccountService;
        const sessionService = yield* SessionService;
        const { boardPageOf } = yield* BoardService;

        const recordRows = Effect.fn('RecordMenuService.recordRows')(function* (
            user: MenuUserInterface,
            sessionId: SessionIdType,
            hasStarted: boolean
        ) {
            const page = yield* boardPageOf(sessionId);
            const rows: ScreenInterface['keyboard'] = [
                ...(isDefined(page) ? [[{ text: recordText(user.locale, 'board'), web_app: { url: page } }]] : []),
                settingsRow(user, sessionId, hasStarted)
            ];

            return rows;
        });

        const rulesScreen = Effect.fn('RecordMenuService.rulesScreen')(function* (
            user: MenuUserInterface,
            sessionId: SessionIdType,
            [kind, index]: readonly string[]
        ) {
            yield* sessionService.require(user.communityId, sessionId);
            const { game, teams, rules: before } = yield* gameRecordService.load(sessionId);
            const { locale } = user;
            const data = (...parts: readonly (string | number)[]) => menuCallback.build('rr', toShortId(sessionId), ...parts);
            const choice = choiceOf({ locale, kind: kind ?? '', rules: before, teamCount: teams.length });

            if (isDefined(choice) && !isDefined(index)) {
                const buttons = choice.options.map(({ text, isChosen }, position) =>
                    choiceButton({ text, callback_data: data(kind ?? '', position) }, isChosen)
                );

                return {
                    text: `<b>${recordText(locale, choice.title)}</b>`,
                    keyboard: [...chunks(buttons, choice.perRow), [{ text: menuText(locale, 'back'), callback_data: data() }]]
                } satisfies ScreenInterface;
            }

            const twoFields = kind === 'f' ? { ...before, fieldCount: before.fieldCount === 1 ? 2 : 1 } : null;
            const next = choice?.options[Number(index)]?.rules ?? twoFields;

            if (isDefined(next)) {
                const actorPersonId = yield* telegramAccountService.personIdOf(user.tgUserId);
                yield* gameRecordService.setRules({ game, teamCount: teams.length, rules: next, actorPersonId });
            }

            const rules = next ?? before;

            return {
                text: `<b>${recordText(locale, 'rulesTitle')}</b>\n${countOf(locale, 'team', teams.length)} · ${countOf(locale, 'field', rules.fieldCount)}\n\n${recordText(locale, 'rulesHint')}`,
                keyboard: [
                    [
                        { text: recordText(locale, 'minutes', { count: rules.minutes }), callback_data: data('m') },
                        { text: goalsText(locale, rules.goalLimit), callback_data: data('g') }
                    ],
                    [
                        {
                            text: fitLabel(recordText(locale, 'drawRule', { rule: drawRuleName(locale, rules.drawRule) }), buttonBudget(1)),
                            callback_data: data('d')
                        }
                    ],
                    ...(teams.length > 3
                        ? [[{ text: recordText(locale, 'fields', { count: rules.fieldCount }), callback_data: data('f') }]]
                        : []),
                    backRow(user, sessionId)
                ]
            } satisfies ScreenInterface;
        });

        return { recordRows, rulesScreen };
    })
}) {
    static readonly layer = Layer.effect(RecordMenuService, RecordMenuService.make);
}
