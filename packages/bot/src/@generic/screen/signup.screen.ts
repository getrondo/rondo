import { isDefined } from '@rnw-community/shared';
import { LocaleEnum, type SessionIdType } from '@rondo/contracts';
import { text, countOf, formatSessionLabel, helperDay, type SessionViewInterface, type SignupNoticeService } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

import { menuText } from '../util/menu-text.util.ts';
import { signupCallback } from '../util/signup-callback.util.ts';
import { signupLabel } from '../util/signup-label.util.ts';

import type * as Effect from 'effect/Effect';

type Pause = Effect.Success<ReturnType<SignupNoticeService['Service']['pauses']>>[number];
type Answer = NonNullable<Effect.Success<ReturnType<SignupNoticeService['Service']['answer']>>>;
type Delivery = NonNullable<Effect.Success<ReturnType<SignupNoticeService['Service']['start']>>>;
type Offer = Extract<Effect.Success<ReturnType<SignupNoticeService['Service']['claim']>>, { readonly game: SessionViewInterface }>;

const label = (locale: LocaleEnum, game: SessionViewInterface, communityName?: string) =>
    [`⚽ <b>${escapeHtml(formatSessionLabel(locale, game))}</b>`, ...(isDefined(communityName) ? [escapeHtml(communityName)] : [])].join(
        '\n'
    );

const numbers = ['', 'одного', 'двох', 'трьох', 'чотирьох', 'п’ятьох', 'шістьох'];
const ask = (locale: LocaleEnum, sessionId: SessionIdType, { count, card }: { readonly count: number; readonly card: boolean }) => ({
    text: menuText(locale, 'signupAsk'),
    callback_data: signupCallback.ask(sessionId, count, card)
});

const prompt = ({ game, admin: { locale, communityName }, taken, minimum, helpers }: Offer) => {
    const gap = minimum - taken;
    const isUkrainian = locale === LocaleEnum.UK;
    const people = (amount: number | string, size: number) => `${amount} ${menuText(locale, size === 1 ? 'signupOne' : 'signupMany')}`;
    const missing = isUkrainian ? people(numbers[gap] ?? gap, gap) : gap;
    const count = isUkrainian ? helpers.length : people(helpers.length, helpers.length);
    const body = menuText(locale, 'signupPrompt', { missing, taken, minimum, count });
    return {
        text: `${label(locale, game, communityName)}\n${body}`,
        keyboard: [[ask(locale, game.id, { count: helpers.length, card: false })]]
    };
};

const invited = (locale: LocaleEnum, sent: number | 'enough' | 'closed' | 'pending') => {
    if (sent === 'pending') {
        return menuText(locale, 'signupPending');
    }
    if (sent === 'closed' || sent === 'enough') {
        return menuText(locale, sent === 'closed' ? 'signupClosed' : 'signupEnough');
    }
    return menuText(locale, sent === 0 ? 'signupFailed' : 'signupSent', {
        sent: locale === LocaleEnum.UK ? (numbers[sent] ?? sent) : sent
    });
};

const result = (locale: LocaleEnum, game: SessionViewInterface, body: string) => ({
    text: `${label(locale, game)}\n\n${body}`,
    keyboard: []
});
const invite = ({ game, recipient: { locale, communityName }, taken }: Delivery) => {
    const left = isDefined(game.capacityMax) ? game.capacityMax - taken : null;
    const places = isDefined(left)
        ? menuText(locale, 'signupPlaces', { places: locale === LocaleEnum.UK ? left : countOf(locale, 'place', left) })
        : '';
    return {
        text: `<b>${menuText(locale, 'signupTitle')}</b>\n${label(locale, game, communityName)}\n\n${places}${menuText(locale, 'signupFirst')}`,
        keyboard: [
            [
                { text: text(locale, 'pollIn'), callback_data: signupCallback.game(game.id, 'yes') },
                { text: menuText(locale, 'signupDecline'), callback_data: signupCallback.game(game.id, 'no') }
            ]
        ]
    };
};

const weekly = ({ game, taken, recipient: { locale, communityName, pollLocale, yes }, notice }: Delivery) => {
    const heading = label(locale, game, communityName);
    if (!isDefined(notice.automaticVersion)) {
        const free = !isDefined(game.capacityMax) || taken < game.capacityMax;
        const queue = menuText(locale, free ? 'signupAvailable' : 'signupQueue', { yes: escapeHtml(yes ?? text(pollLocale, 'pollIn')) });
        return { text: `${heading}\n\n${queue}`, keyboard: [] };
    }
    return {
        text: `<b>${menuText(locale, 'signupIn')}</b>\n${heading}\n\n${menuText(locale, 'signupNote')}`,
        keyboard: [[{ text: menuText(locale, 'signupSkip'), callback_data: signupCallback.game(game.id, 'skip') }]]
    };
};

const answer = (locale: LocaleEnum, { game, status, weekday, pollLocale, yes, no }: Answer) => {
    const next = isDefined(weekday) ? ` ${signupLabel(locale, weekday).nextTime}` : '';
    const keys = {
        joined: 'signupJoined',
        in: 'signupIn',
        voted: 'signupVoted',
        waiting: 'signupWaiting',
        out: 'signupOut',
        declined: 'signupDeclined',
        skipped: 'signupSkipped',
        late: 'signupLate',
        moved: 'signupMoved',
        full: 'signupFull'
    } as const;
    return result(
        locale,
        game,
        menuText(locale, keys[status], {
            next,
            joined: menuText(locale, 'signupIn'),
            yes: escapeHtml(yes ?? text(pollLocale, 'pollIn')),
            no: escapeHtml(no ?? text(pollLocale, 'pollOut'))
        })
    );
};

const paused = ({ locale, communityId, communityName: name, weekday: day, missed }: Pause) => {
    const { on, again } = signupLabel(locale, day);
    const reason = missed ? 'signupMissed' : 'signupTwice';
    const body = menuText(locale, day === helperDay ? 'signupIgnored' : reason, { on });
    return {
        text: `⚽ <b>${escapeHtml(name)}</b>\n\n${body}`,
        keyboard: [[{ text: again, callback_data: signupCallback.preference(communityId, day, 'again') }]]
    };
};

export const signupScreen = { result, ask, prompt, invited, invite, weekly, answer, paused };
