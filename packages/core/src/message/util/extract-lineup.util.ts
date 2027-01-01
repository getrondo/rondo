import { isNotEmptyString, isDefined, isNotEmptyArray } from '@rnw-community/shared';
import * as Option from 'effect/Option';

import { teamBadges } from '../../@generic/constant/team-badges.constant.ts';
import { instantToLocalDate } from '../../@generic/util/instant-to-local-date.util.ts';
import { normalizeAlias } from '../../@generic/util/normalize-alias.util.ts';
import { defaultGuestPatterns } from '../constant/default-guest-patterns.constant.ts';
import { firstMentionMarker } from '../constant/first-mention-marker.constant.ts';
import { pricePattern } from '../constant/price-pattern.constant.ts';
import { statedDateConfidence } from '../constant/stated-date-confidence.constant.ts';

import { compilePatterns } from './compile-patterns.util.ts';
import { findLocalTime } from './find-local-time.util.ts';
import { guestsIn } from './guests-in.util.ts';
import { resolveGameDate } from './resolve-game-date.util.ts';
import { toMember } from './to-member.util.ts';

import type { LineupFactInterface } from '../interface/lineup-fact.interface.ts';
import type { LineupMemberInterface } from '../interface/lineup-member.interface.ts';
import type { LineupTeamInterface } from '../interface/lineup-team.interface.ts';
import type { RosterContextInterface } from '../interface/roster-context.interface.ts';
import type { TelegramMessageType } from '../type/telegram-message.type.ts';
import type { CommunitySettingsSchema } from '@rondo/contracts';

const noise = /^(?:может|возможно|опозда|придет|приедет|резерв|в резерве|мяч|манишк|оплата|по \d)/iu;

const stripParentheses = (text: string): string => {
    const open = text.indexOf('(');
    const close = open === -1 ? -1 : text.indexOf(')', open);

    return close === -1 ? text : `${text.slice(0, open)}${stripParentheses(text.slice(close + 1))}`;
};

const maxNameLength = 32;

const splitMembers = (segment: string): string[] =>
    segment
        .split(/[,\n/;]|\.\s|\sи\s|\sі\s/u)
        .map(part => stripParentheses(part).trim())
        .filter(part => isNotEmptyString(part) && part.length <= maxNameLength && !noise.test(part) && !/^\d+$/u.test(part));

const attachLooseGuests = (segments: readonly string[]): string[] => {
    const attached: string[] = [];

    for (const segment of segments) {
        const previous = attached.at(-1);

        if (!/^\+ ?\d{1,2}$/u.test(segment)) {
            attached.push(segment);
        } else if (isDefined(previous) && guestsIn(previous) === 0) {
            attached.splice(-1, 1, `${previous} ${segment}`);
        }
    }

    return attached;
};

const markMentions = (text: string, mentions: NonNullable<TelegramMessageType['mentions']>): string =>
    mentions.reduceRight(
        (marked, mention, index) =>
            isDefined(mention.userId)
                ? `${marked.slice(0, mention.offset + mention.text.length)}${String.fromCodePoint(firstMentionMarker + index)}${marked.slice(mention.offset + mention.text.length)}`
                : marked,
        text
    );

const escapeEmoji = (emoji: string): string => emoji.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&');

const colorLabel = /^[^:\n]*?(?:ые|ие|і|i)\s*:/iu;

const teamHeading = /^[\p{L}\s]+·\s*\d+$/u;

const parseTeam = (rawSegment: string, context: RosterContextInterface): LineupMemberInterface[] => {
    const segment = rawSegment.split(/\n\s*\n/u)[0] ?? '';
    const [firstLine = '', ...rest] = segment.replace(colorLabel, '').split('\n');
    const names = teamHeading.test(stripParentheses(firstLine).trim()) ? rest.join('\n') : firstLine;

    return attachLooseGuests(splitMembers(names))
        .map(token => toMember(token, context))
        .filter(member => isDefined(member));
};

const minNamesPerTeam = 4;
const minNamesForUnknownEmoji = 3;
const maxWordsInName = 4;
const teamLine = /^[ \t]*(\p{Extended_Pictographic})(.*)$/u;

const clockTime = /\d{1,2}[.:]\d{2}/u;

interface TeamLine {
    readonly emoji: string;
    readonly names: readonly string[];
}

const isNameList = (names: readonly string[], least: number): boolean =>
    names.length >= least &&
    names.every(
        name =>
            !name.includes(':') &&
            !clockTime.test(name) &&
            name.trim().split(/\s+/u).length <= maxWordsInName &&
            name.trim().length <= maxNameLength
    );

const badgeEmojis: readonly string[] = [...teamBadges.map(({ badge }) => badge), ...teamBadges.flatMap(({ aliases }) => aliases)];

const knownEmojis = (config: typeof CommunitySettingsSchema.fields.ingest.schema.Type): string[] => [
    ...new Set([...config.teamColors.map(color => color.emoji), ...badgeEmojis])
];

const teamLinesOf = (text: string, config: typeof CommunitySettingsSchema.fields.ingest.schema.Type): TeamLine[] =>
    text.split('\n').flatMap(line => {
        const [, emoji, rest = ''] = teamLine.exec(line) ?? [];
        const isKnown = knownEmojis(config).some(known => known === emoji);
        const names = (isKnown ? rest.replace(colorLabel, '') : rest)
            .split(/[,;]/u)
            .map(part => stripParentheses(part))
            .filter(part => /\p{L}|\+\s?\d/u.test(part));

        return isDefined(emoji) ? [{ emoji, names }] : [];
    });

const teamEmojis = (lines: readonly TeamLine[], config: typeof CommunitySettingsSchema.fields.ingest.schema.Type): string[] => {
    const known = knownEmojis(config);
    const isSquad = lines.some(({ emoji, names }) => known.includes(emoji) && isNameList(names, 1));
    const unknown = lines.filter(({ emoji, names }) => isSquad && !known.includes(emoji) && isNameList(names, minNamesForUnknownEmoji));

    return [...known, ...new Set(unknown.map(({ emoji }) => emoji))];
};

const isSquadByStructure = (lines: readonly TeamLine[], config: typeof CommunitySettingsSchema.fields.ingest.schema.Type): boolean => {
    const known = new Set(knownEmojis(config));
    const squads = lines.filter(({ emoji, names }) => known.has(emoji) && isNameList(names, minNamesPerTeam));

    return new Set(squads.map(({ emoji }) => emoji)).size >= 2;
};

const withoutSecondList = (teams: readonly LineupTeamInterface[]): LineupTeamInterface[] => {
    const repeated = teams.findIndex((team, index) => {
        const before = teams.slice(0, index);
        const listed = new Set(before.flatMap(({ members }) => members.map(({ aliasNorm }) => aliasNorm)));
        const again = team.members.filter(({ aliasNorm }) => listed.has(aliasNorm));

        return before.some(({ emoji }) => emoji === team.emoji) && again.length * 2 > team.members.length;
    });

    return repeated === -1 ? [...teams] : teams.slice(0, repeated);
};

const isCaptainsOnly = (teams: readonly LineupTeamInterface[]): boolean => teams.every(({ members }) => members.length === 1);

// One emoji in front of every line is a bulleted list, such as a greeting that looks back at the year
const isBulletList = (teams: readonly LineupTeamInterface[]): boolean => new Set(teams.map(({ emoji }) => emoji)).size === 1;

const buildTeams = (
    text: string,
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
    mentions: RosterContextInterface['mentions']
): { header: string; teams: LineupTeamInterface[] } => {
    const emojis = teamEmojis(teamLinesOf(text, config), config).map(emoji => escapeEmoji(emoji));
    const parts = markMentions(text, mentions).split(new RegExp(`(?<!\\d ?)(${emojis.join('|')})`, 'u'));
    const context = {
        selfAliases: new Set(config.selfAliases.map(normalizeAlias)),
        guestPatterns: compilePatterns(config.guestPatterns ?? defaultGuestPatterns),
        mentions
    };
    const teams: LineupTeamInterface[] = [];

    for (let index = 1; index < parts.length; index += 2) {
        const members = parseTeam(parts[index + 1] ?? '', context);

        if (isNotEmptyArray(members)) {
            teams.push({ ordinal: teams.length + 1, emoji: parts[index] ?? '', members });
        }
    }

    return { header: parts[0] ?? '', teams: withoutSecondList(teams) };
};

export const extractLineup = (
    message: TelegramMessageType,
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
    venueOf: (text: string) => string | undefined
): LineupFactInterface | undefined =>
    Option.all({ text: Option.fromNullishOr(message.text), sentAt: Option.fromNullishOr(message.sentAt) }).pipe(
        Option.filter(
            ({ text }) =>
                /состав|склад|^(?:(?:updated|neue) )?teams:/imu.test(text) || isSquadByStructure(teamLinesOf(text, config), config)
        ),
        Option.flatMap(({ text, sentAt }) => {
            const { header, teams } = buildTeams(text, config, message.mentions ?? []);
            const postedDate = instantToLocalDate(sentAt, config.timeZone);
            const headerDate = resolveGameDate(header, postedDate);

            return teams.length < 2 || isCaptainsOnly(teams) || isBulletList(teams)
                ? Option.none()
                : Option.some({
                      messageId: message.id,
                      ...(isDefined(message.forwardedFrom) ? {} : { authorId: message.authorId }),
                      postedAt: sentAt,
                      postedDate,
                      localDate: headerDate.confidence >= statedDateConfidence ? headerDate.date : postedDate,
                      localTime: findLocalTime(header),
                      venueKey: venueOf(header),
                      title: header.trim().split(/\n\s*\n/u)[0] ?? '',
                      teams,
                      priceCents: Option.fromNullishOr(pricePattern.exec(text)).pipe(
                          Option.map(price => Number(price[1]) * 100),
                          Option.getOrUndefined
                      )
                  });
        }),
        Option.getOrUndefined
    );
