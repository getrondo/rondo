import { isNotEmptyString, isDefined } from '@rnw-community/shared';
import * as Option from 'effect/Option';

import { normalizeAlias } from '../../@generic/util/normalize-alias.util.ts';
import { firstMentionMarker } from '../constant/first-mention-marker.constant.ts';
import { guestSuffix } from '../constant/guest-suffix.constant.ts';

import { guestsIn } from './guests-in.util.ts';

import type { LineupMemberInterface } from '../interface/lineup-member.interface.ts';
import type { RosterContextInterface } from '../interface/roster-context.interface.ts';
import type { TelegramMessageType } from '../type/telegram-message.type.ts';

const gkPattern = 'вратарь|воротар|на воротах|🧤';
const newcomerPattern = 'новый|новенький|новий|новичок';
const gkMarker = new RegExp(gkPattern, 'giu');
const newcomerMarker = new RegExp(newcomerPattern, 'giu');
const isGkText = new RegExp(gkPattern, 'iu');
const isNewcomerText = new RegExp(newcomerPattern, 'iu');

const removeMarker = (text: string, marker: RegExp): string => {
    const pieces = text.split(marker);

    return pieces.map((piece, index) => (index < pieces.length - 1 ? piece.trimEnd() : piece)).join('');
};

const stripTrailingPunctuation = (text: string): string => (/[.!:]$/u.test(text) ? stripTrailingPunctuation(text.slice(0, -1)) : text);

const playerName = (text: string): string => {
    const words = text.split(/\s/u).filter(word => isNotEmptyString(word));
    const absent = words.findIndex((word, index) => index > 0 && word.toLowerCase() === 'без');
    const present = absent === -1 ? words : words.slice(0, absent);

    return present.join(' ').replace(guestSuffix, '').trim();
};

const mentionMarker = /\p{Co}/u;

const mentionedUserId = (token: string, mentions: NonNullable<TelegramMessageType['mentions']>): number | undefined =>
    Option.fromNullishOr(mentionMarker.exec(token)?.[0].codePointAt(0)).pipe(
        Option.flatMapNullishOr(code => mentions[code - firstMentionMarker]?.userId),
        Option.getOrUndefined
    );

const describedGuest = (raw: string, guestPatterns: readonly RegExp[]): LineupMemberInterface['guest'] =>
    Option.fromNullishOr(guestPatterns.map(pattern => pattern.exec(raw)).find(match => isDefined(match))).pipe(
        Option.map(({ groups }) => ({ host: groups?.host, count: Number(groups?.count ?? 1) })),
        Option.getOrUndefined
    );

export const toMember = (
    token: string,
    { selfAliases, mentions, guestPatterns }: RosterContextInterface
): LineupMemberInterface | undefined => {
    const raw = token.replace(mentionMarker, '').trim();
    const guest = describedGuest(raw, guestPatterns);

    if (isDefined(guest)) {
        return {
            raw,
            alias: raw,
            aliasNorm: normalizeAlias(raw),
            isGk: isGkText.test(raw),
            isNewcomer: isNewcomerText.test(raw),
            isSelf: false,
            guests: 0,
            guest
        };
    }

    const named = stripTrailingPunctuation(removeMarker(removeMarker(raw, gkMarker), newcomerMarker).trim());
    const alias = playerName(named);
    const aliasNorm = normalizeAlias(alias);

    return Option.some({
        raw,
        userId: mentionedUserId(token, mentions),
        handle: /^@(\w+)$/u.exec(alias)?.[1],
        alias,
        aliasNorm,
        isGk: isGkText.test(raw),
        isNewcomer: isNewcomerText.test(raw),
        isSelf: selfAliases.has(aliasNorm),
        guests: guestsIn(named)
    }).pipe(
        Option.filter(member => member.aliasNorm.length >= 2 || member.isSelf),
        Option.getOrUndefined
    );
};
