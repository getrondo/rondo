import { isDefined } from '@rnw-community/shared';

import { countOf } from '../../@generic/util/count-of.util.ts';
import { minimumOf } from '../../session/util/minimum-of.util.ts';

import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';
import type { LocaleEnum } from '@rondo/contracts';

const ordinals = {
    uk: ['першу', 'другу', 'третю', 'четверту', 'п’яту', 'шосту', 'сьому', 'восьму', 'дев’яту', 'десяту'],
    ru: ['первую', 'вторую', 'третью', 'четвёртую', 'пятую', 'шестую', 'седьмую', 'восьмую', 'девятую', 'десятую']
};

interface HeadlineInput {
    readonly locale: `${LocaleEnum}`;
    readonly game: Pick<SessionViewInterface, 'capacityMin' | 'capacityMax' | 'fieldsPlanned' | 'startsAt' | 'status'>;
    readonly taken: number;
    readonly now: Date;
}

export const listHeadline = ({ locale, game, taken, now }: HeadlineInput): string | null => {
    if (game.status === 'cancelled' || game.status === 'moved') {
        if (game.status === 'moved') {
            return '↪️ Перенесено';
        }

        return locale === 'uk' ? '❌ Гру скасовано' : '❌ Игра отменена';
    }
    if (now >= game.startsAt || game.status === 'played') {
        return null;
    }

    const fields = Math.max(1, game.fieldsPlanned ?? 1);
    const minimum = minimumOf(game.capacityMin, game.capacityMax, fields);
    const maximum = game.capacityMax ?? Infinity;
    const left = minimum - taken;
    if (left > 0) {
        return locale === 'uk' ? `Ще ${left}, і граємо` : `Ещё ${left}, и играем`;
    }
    if (taken >= maximum) {
        return locale === 'uk' ? '✅ Повний склад' : '✅ Полный состав';
    }

    const playing = locale === 'uk' ? '✅ Граємо' : '✅ Играем';
    const more = locale === 'uk' ? 'Ще' : 'Ещё';
    const size = Math.floor(minimum / (2 * fields));
    const next = Math.floor(taken / size) + 1;
    const needed = next * size - taken;
    if (size === 0 || next * size > maximum) {
        return Number.isFinite(maximum) ? `${playing}. ${more} ${countOf(locale, 'place', maximum - taken)}` : playing;
    }
    const ordinal = ordinals[locale][next - 1];
    const team = isDefined(ordinal) ? `${ordinal} команду` : `команду №${next}`;

    return `${playing}. ${more} ${needed} на ${team}`;
};
