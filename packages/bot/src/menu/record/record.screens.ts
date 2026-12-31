import { isDefined } from '@rnw-community/shared';
import { DrawRuleEnum, type LocaleEnum } from '@rondo/contracts';
import {
    PostDeliveryService,
    postStateOf,
    type PostStateType,
    ActionFailedError,
    countOf,
    formatSessionLabel,
    chunks,
    type SessionViewInterface,
    SessionService,
    TelegramAccountService,
    GroupSettingsService
} from '@rondo/core';
import { loadGame } from '@rondo/core/record/game-record.service';
import { setRules } from '@rondo/core/record/game-rules.repository';
import { escapeHtml } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { boardPageOf } from '../../board/board-links';
import { buttonBudget } from '../../utils/button-budget.util';
import { fitLabel } from '../../utils/fit-label.util';
import { toShortId } from '../../utils/to-short-id.util';
import { menuText } from '../menu-text';

import { postTargetOf, renderRecord, type PostTarget } from './deliver-post';
import { choiceButton } from './record-post';
import { drawRuleName, recordText, type RecordKey } from './record-text';

import type { MenuButton, MenuUser, Screen, ScreenButton } from '../screen.interface';
import type { GameRulesType } from '@rondo/board';

const minuteSteps = [5, 6, 7, 8, 10, 12, 15];
const goalSteps = [1, 2, 3, 5, null];

const backRow = (user: Pick<MenuUser, 'locale'>, sessionId: string): MenuButton[] => [
    { text: menuText(user.locale, 'back'), callback_data: `m:g:${toShortId(sessionId)}` },
    { text: menuText(user.locale, 'home_'), callback_data: 'm:h' }
];

const settingsRow = (user: MenuUser, sessionId: string, hasStarted: boolean): MenuButton[] => [
    ...(hasStarted
        ? [{ text: recordText(user.locale, 'post', { where: '…' }).replace(/ «…»$/u, ''), callback_data: `m:rp:${toShortId(sessionId)}` }]
        : []),
    { text: recordText(user.locale, 'rules'), callback_data: `m:rr:${toShortId(sessionId)}` }
];

export const recordRows = Effect.fn('Bot.recordRows')(function* (user: MenuUser, sessionId: string, hasStarted: boolean) {
    const page = yield* boardPageOf(sessionId);
    const rows: ScreenButton[][] = [
        ...(isDefined(page) ? [[{ text: recordText(user.locale, 'board'), web_app: { url: page } }]] : []),
        settingsRow(user, sessionId, hasStarted)
    ];

    return rows;
});

// The approval counts for the group and topic on the button
const placeOf = ({ chatId, topicId }: PostTarget): string => `${chatId}_${topicId ?? 0}`;

export const postScreenIn = (
    user: Pick<MenuUser, 'locale'>,
    game: SessionViewInterface,
    target: PostTarget,
    state: PostStateType
): Screen => {
    const sessionId = game.id;
    const where = target.title;
    const send = (key: 'postSend' | 'postAgain' | 'postCheck', op: string): MenuButton[] => [
        {
            text: fitLabel(recordText(user.locale, key, { where }), buttonBudget(1)),
            callback_data: `m:${op}:${toShortId(sessionId)}:${placeOf(target)}`
        }
    ];
    const shown = {
        none: { key: 'postAsk', rows: [send('postSend', 'rs')] },
        busy: { key: 'postBusy', rows: [send('postCheck', 'rp')] },
        sent: { key: 'postSent', rows: [] },
        uncertain: { key: 'postUnknown', rows: [send('postAgain', 'rt')] }
    } as const;

    return {
        text: recordText(user.locale, shown[state].key, {
            where: escapeHtml(where),
            game: escapeHtml(formatSessionLabel(user.locale, game))
        }),
        keyboard: [...shown[state].rows, backRow(user, sessionId)]
    };
};

export const postScreen = Effect.fn('Bot.postScreen')(function* (user: MenuUser, sessionId: string, op: string, place?: string) {
    const postDeliveryService = yield* PostDeliveryService;
    const groupSettingsService = yield* GroupSettingsService;
    const sessionService = yield* SessionService;

    const game = yield* sessionService.require(user.communityId, sessionId);
    const target = yield* postTargetOf(user.communityId, sessionId);
    const approver = yield* groupSettingsService.approverOf(user.communityId);

    if (!Option.exists(approver, ({ tgUserId }) => tgUserId === user.tgUserId)) {
        const name = Option.match(approver, { onNone: () => '…', onSome: found => found.name });

        return {
            text: recordText(user.locale, 'postApprover', { name: escapeHtml(name) }),
            keyboard: [backRow(user, sessionId)]
        } satisfies Screen;
    }

    if (user.now < game.startsAt) {
        return yield* ActionFailedError.make({ failure: { code: 'game_not_started' } });
    }

    if (op === 'rp' || place !== placeOf(target)) {
        const row = yield* postDeliveryService.rowOf(sessionId);

        return postScreenIn(user, game, target, postStateOf(row, user.now));
    }

    const state = yield* postDeliveryService
        .posts('record', renderRecord)
        .publishPost({
            sessionId,
            target,
            approval: { _tag: 'approver', tgUserId: user.tgUserId },
            isAgain: op === 'rt',
            now: user.now
        })
        .pipe(Effect.catchTag('TelegramApiError', () => ActionFailedError.make({ failure: { code: 'telegram_refused' } })));

    return postScreenIn(user, game, target, state);
});

const goalsText = (locale: `${LocaleEnum}`, goals: number | null): string =>
    isDefined(goals) ? recordText(locale, 'goalLimit', { count: goals }) : recordText(locale, 'noLimit');

interface RuleChoice {
    readonly title: RecordKey;
    readonly perRow: number;
    readonly options: readonly { readonly text: string; readonly isChosen: boolean; readonly rules: GameRulesType }[];
}

const choiceOf = (locale: `${LocaleEnum}`, kind: string, rules: GameRulesType, teamCount: number): RuleChoice | null => {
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

export const rulesScreen = Effect.fn('Bot.rulesScreen')(function* (user: MenuUser, sessionId: string, [kind, index]: readonly string[]) {
    const telegramAccountService = yield* TelegramAccountService;
    const sessionService = yield* SessionService;

    yield* sessionService.require(user.communityId, sessionId);
    const { game, teams, rules: before } = yield* loadGame(sessionId);
    const { locale } = user;
    const data = (...parts: readonly (string | number)[]) => ['m', 'rr', toShortId(sessionId), ...parts].join(':');
    const choice = choiceOf(locale, kind ?? '', before, teams.length);

    if (isDefined(choice) && !isDefined(index)) {
        const buttons = choice.options.map(({ text, isChosen }, position) =>
            choiceButton({ text, callback_data: data(kind ?? '', position) }, isChosen)
        );

        return {
            text: `<b>${recordText(locale, choice.title)}</b>`,
            keyboard: [...chunks(buttons, choice.perRow), [{ text: menuText(locale, 'back'), callback_data: data() }]]
        } satisfies Screen;
    }

    const twoFields = kind === 'f' ? { ...before, fieldCount: before.fieldCount === 1 ? 2 : 1 } : null;
    const next = choice?.options[Number(index)]?.rules ?? twoFields;

    if (isDefined(next)) {
        const actorPersonId = yield* telegramAccountService.personIdOf(user.tgUserId);
        yield* setRules({ game, teamCount: teams.length, rules: next, actorPersonId });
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
            ...(teams.length > 3 ? [[{ text: recordText(locale, 'fields', { count: rules.fieldCount }), callback_data: data('f') }]] : []),
            backRow(user, sessionId)
        ]
    } satisfies Screen;
});
