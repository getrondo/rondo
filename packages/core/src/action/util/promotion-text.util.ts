import { isDefined, isNotEmptyString, isNotEmptyArray } from '@rnw-community/shared';
import { LocaleEnum, type ActionSchema } from '@rondo/contracts';
import * as Predicate from 'effect/Predicate';

import { countOf } from '../../@generic/util/count-of.util.ts';
import { fitNames } from '../../@generic/util/fit-names.util.ts';
import { quoted } from '../../@generic/util/quoted.util.ts';
import { minimumOf } from '../../session/util/minimum-of.util.ts';

type Update = typeof ActionSchema.cases.update_session.Type;

const capacityFacts = (locale: LocaleEnum, action: Update, promoted: number) => {
    const { fieldsPlanned, capacityMax } = action;
    const noLimit = { uk: 'Без ліміту', en: 'No limit', de: 'Kein Limit' }[locale];
    const limit = isDefined(capacityMax)
        ? {
              uk: `До ${capacityMax} місць`,
              en: `Up to ${countOf(locale, 'place', capacityMax)}`,
              de: `Max. ${countOf(locale, 'place', capacityMax)}`
          }[locale]
        : noLimit;
    const change = isDefined(fieldsPlanned) ? countOf(locale, 'field', fieldsPlanned) : limit;
    const maximum = Predicate.isUndefined(capacityMax) ? (action.seen?.capacityMax ?? null) : capacityMax;
    const minimum = minimumOf(action.capacityMin ?? action.seen?.capacityMin, maximum, fieldsPlanned);
    const signed = (action.seen?.occupied ?? 0) + promoted;
    const min = `${{ uk: 'мінімум', en: 'minimum', de: 'mindestens' }[locale]} ${minimum}`;
    const count = isDefined(maximum) ? `${signed} ${{ uk: 'з', en: 'of', de: 'von' }[locale]} ${maximum}` : String(signed);
    const size = isDefined(maximum) ? countOf(locale, 'place', maximum) : noLimit;
    const facts = [...(isDefined(fieldsPlanned) ? [change] : []), size, min].join(' · ');
    const short = {
        uk: `Бракуватиме ${minimum - signed}.`,
        en: `Still ${minimum - signed} short.`,
        de: `Es fehlen noch ${minimum - signed}.`
    }[locale];
    return { change, facts, short: minimum > signed ? [short] : [], summary: [change, count, min].join(' · ') };
};

export const promotionText = (locale: LocaleEnum, action: Update) => {
    const { promotion } = action;
    const list = new Intl.ListFormat(locale);
    const players = promotion?.players ?? [];
    const many = players.length > 1;
    const names = list.format(fitNames(players, 3000, player => player.displayName));
    const { change, facts, short, summary } = capacityFacts(locale, action, players.length);
    const titles = promotion?.titles?.map(title => quoted(locale, title)) ?? [promotion?.where ?? ''];
    const privateChat = promotion?.targets.some(target => !target.chatId.startsWith('-')) === true;
    const personal = { uk: 'особисті повідомлення', en: 'private messages', de: 'Privatnachrichten' }[locale];
    const target = list.format([...titles, privateChat ? personal : ''].filter(isNotEmptyString));
    const move = {
        uk: `${names} ${many ? 'зайдуть' : 'зайде'} у склад.`,
        en: `${names} ${many ? 'join' : 'joins'} the lineup.`,
        de: `${names} ${many ? 'rücken' : 'rückt'} nach.`
    }[locale];
    const notice = { uk: `Напишу про це в ${target}.`, en: `I’ll post this in ${target}.`, de: `Ich melde das in ${target}.` }[locale];
    const next = isNotEmptyString(target) ? `${move} ${notice}` : move;
    const question = [summary, ...short, ...(isNotEmptyArray(players) ? [next] : [])].join('\n');
    const joined = { uk: `${names} у складі.`, en: `${names} ${many ? 'are' : 'is'} in.`, de: `${names} ${many ? 'sind' : 'ist'} dabei.` }[
        locale
    ];
    const announced = {
        uk: `Написав у ${target}, що ${joined}`,
        en: `Posted in ${target}: ${joined}`,
        de: `In ${target} gemeldet: ${joined}`
    }[locale];
    const failed = { uk: 'Надсилання не підтверджено.', en: 'Delivery unconfirmed.', de: 'Zustellung unbestätigt.' }[locale];
    const quiet = isNotEmptyString(target) ? `${joined} ${failed}` : joined;
    const receipt = (sent: boolean) => [`✓ ${facts}`, ...(isNotEmptyArray(players) ? [sent ? announced : quiet] : [])].join('\n');
    const label =
        locale === LocaleEnum.EN && !isDefined(action.fieldsPlanned) && isDefined(action.capacityMax)
            ? countOf(locale, 'place', action.capacityMax)
            : change.charAt(0).toLowerCase() + change.slice(1);
    return {
        question,
        button: `${{ uk: 'Так', en: 'Yes', de: 'Ja' }[locale]}, ${label}`,
        receipt
    };
};
