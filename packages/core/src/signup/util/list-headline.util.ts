import { isDefined } from '@rnw-community/shared';
import { LocaleEnum, SessionStatusEnum } from '@rondo/contracts';

import { countOf } from '../../@generic/util/count-of.util.ts';
import { minimumOf } from '../../session/util/minimum-of.util.ts';

import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';

const ordinals = ['першу', 'другу', 'третю', 'четверту', 'п’яту', 'шосту', 'сьому', 'восьму', 'дев’яту', 'десяту'];

interface HeadlineInput {
    readonly locale: LocaleEnum;
    readonly game: Pick<SessionViewInterface, 'capacityMin' | 'capacityMax' | 'fieldsPlanned' | 'startsAt' | 'status'>;
    readonly taken: number;
    readonly now: Date;
}

export const listHeadline = ({ locale, game, taken, now }: HeadlineInput): string | null => {
    if (game.status === SessionStatusEnum.CANCELLED || game.status === SessionStatusEnum.MOVED) {
        if (game.status === SessionStatusEnum.MOVED) {
            return { uk: '↪️ Перенесено', en: '↪️ Rescheduled', de: '↪️ Verschoben' }[locale];
        }

        return { uk: '❌ Гру скасовано', en: '❌ Game cancelled', de: '❌ Spiel abgesagt' }[locale];
    }
    if (now >= game.startsAt || game.status === SessionStatusEnum.PLAYED) {
        return null;
    }

    const fields = Math.max(1, game.fieldsPlanned ?? 1);
    const minimum = minimumOf(game.capacityMin, game.capacityMax, fields);
    const maximum = game.capacityMax ?? Infinity;
    const left = minimum - taken;
    if (left > 0) {
        return { uk: `Ще ${left}, і граємо`, en: `${left} more and we’re on`, de: `Noch ${left}, dann spielen wir` }[locale];
    }
    if (taken >= maximum) {
        return { uk: '✅ Повний склад', en: '✅ Game full', de: '✅ Spiel voll' }[locale];
    }

    const playing = { uk: '✅ Граємо', en: '✅ Game on', de: '✅ Wir spielen' }[locale];
    const more = { uk: 'Ще', en: '', de: 'Noch' }[locale];
    const size = Math.floor(minimum / (2 * fields));
    const next = Math.floor(taken / size) + 1;
    const needed = next * size - taken;
    if (size === 0 || next * size > maximum) {
        if (!Number.isFinite(maximum)) {
            return playing;
        }
        const places = countOf(locale, 'place', maximum - taken);
        return locale === LocaleEnum.EN ? `${playing}. ${places} left` : `${playing}. ${more} ${places}`;
    }
    if (locale === LocaleEnum.EN) {
        const team = next === 3 ? 'a third team' : `team ${next}`;
        return `${playing}. ${needed} more for ${team}`;
    }
    if (locale === LocaleEnum.DE) {
        const team = next === 3 ? 'ein drittes Team' : `Team ${next}`;
        return `${playing}. Noch ${needed} für ${team}`;
    }
    const ordinal = ordinals[next - 1];
    const team = isDefined(ordinal) ? `${ordinal} команду` : `команду №${next}`;

    return `${playing}. ${more} ${needed} на ${team}`;
};
