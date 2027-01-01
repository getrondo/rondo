import { isDefined, isNotEmptyString, isNotEmptyArray } from '@rnw-community/shared';
import { LocaleEnum, type ActionSchema } from '@rondo/contracts';
import * as Predicate from 'effect/Predicate';

import { countOf } from '../../@generic/util/count-of.util.ts';
import { minimumOf } from '../../session/util/minimum-of.util.ts';

type Update = typeof ActionSchema.cases.update_session.Type;

const capacityFacts = (locale: LocaleEnum, action: Update, promoted: number) => {
    const { fieldsPlanned, capacityMax } = action;
    const uk = locale === LocaleEnum.UK;
    const noLimit = uk ? 'Без ліміту' : 'Без лимита';
    const places = uk ? 'місць' : 'мест';
    const limit = isDefined(capacityMax) ? `До ${capacityMax} ${places}` : noLimit;
    const change = isDefined(fieldsPlanned) ? countOf(locale, 'field', fieldsPlanned) : limit;
    const maximum = Predicate.isUndefined(capacityMax) ? (action.seen?.capacityMax ?? null) : capacityMax;
    const minimum = minimumOf(action.capacityMin ?? action.seen?.capacityMin, maximum, fieldsPlanned);
    const signed = (action.seen?.occupied ?? 0) + promoted;
    const min = `${uk ? 'мінімум' : 'минимум'} ${minimum}`;
    const count = isDefined(maximum) ? `${signed} ${uk ? 'з' : 'из'} ${maximum}` : String(signed);
    const size = isDefined(maximum) ? countOf(locale, 'place', maximum) : noLimit;
    const facts = [...(isDefined(fieldsPlanned) ? [change] : []), size, min].join(' · ');
    const short = uk ? `Бракуватиме ${minimum - signed}.` : `Не хватит ${minimum - signed}.`;
    return { change, facts, short: minimum > signed ? [short] : [], summary: [change, count, min].join(' · ') };
};

export const promotionText = (locale: LocaleEnum, action: Update) => {
    const { promotion } = action;
    const uk = locale === LocaleEnum.UK;
    const players = promotion?.players.map(player => player.displayName) ?? [];
    const many = players.length > 1;
    const names = many ? players.slice(0, -1).join(', ') + (uk ? ' і ' : ' и ') + (players.at(-1) ?? '') : players.join('');
    const { change, facts, short, summary } = capacityFacts(locale, action, players.length);
    const where = promotion?.where ?? '';
    const privateChat = promotion?.targets.some(target => !target.chatId.startsWith('-')) === true;
    const personal = uk ? 'особисті повідомлення' : 'личные сообщения';
    const target = [where, privateChat ? personal : ''].filter(isNotEmptyString).join(uk ? ' і ' : ' и ');
    const verb = uk ? ['зайде', 'зайдуть'] : ['войдёт', 'войдут'];
    const move = uk ? `${names} ${verb[Number(many)]} у склад.` : `${names} ${verb[Number(many)]} в состав.`;
    const notice = uk ? `Напишу про це в ${target}.` : `Напишу об этом в ${target}.`;
    const next = isNotEmptyString(target) ? `${move} ${notice}` : move;
    const question = [summary, ...short, ...(isNotEmptyArray(players) ? [next] : [])].join('\n');
    const announced = uk ? `Написав у ${target}, що ${names} у складі.` : `Написал в ${target}, что ${names} в составе.`;
    const joined = uk ? `${names} у складі.` : `${names} в составе.`;
    const failed = uk ? 'Надсилання не підтверджено.' : 'Отправка не подтверждена.';
    const quiet = isNotEmptyString(target) ? `${joined} ${failed}` : joined;
    const receipt = (sent: boolean) => [`✓ ${facts}`, ...(isNotEmptyArray(players) ? [sent ? announced : quiet] : [])].join('\n');
    return { question, button: `${uk ? 'Так' : 'Да'}, ${change.toLowerCase()}`, receipt };
};
