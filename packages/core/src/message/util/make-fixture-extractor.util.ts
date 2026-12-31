import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import * as Option from 'effect/Option';

import { addDays } from '../../@generic/util/add-days.util.ts';
import { instantToLocalDate } from '../../@generic/util/instant-to-local-date.util.ts';
import { isCalendarDate } from '../../@generic/util/is-calendar-date.util.ts';
import { normalizeAlias } from '../../@generic/util/normalize-alias.util.ts';
import { maxMessageLength } from '../constant/max-message-length.constant.ts';

import { compilePatterns } from './compile-patterns.util.ts';
import { matchesAny } from './matches-any.util.ts';
import { organizerPost } from './organizer-post.util.ts';
import { resolveGameDate } from './resolve-game-date.util.ts';

import type { FixtureFactInterface } from '../interface/fixture-fact.interface.ts';
import type { TelegramMessageType } from '../type/telegram-message.type.ts';
import type { CommunitySettingsSchema } from '@rondo/contracts';

interface FixtureContext {
    readonly isOurs: (side: string) => boolean;
    readonly message: TelegramMessageType;
    readonly text: string;
    readonly localDate: string;
    readonly squads: readonly { name: string; regexes: RegExp[]; context: RegExp[] }[];
}
const scorePattern = /(?<![\d.])(\d{1,2})\s*[:–-]\s*(\d{1,2})(?![\d.:])/u;
const pairingPattern = /^(.{2,40}?)[-–—](.{2,40}?)(?:[:.]?\s*(\d{1,2})\s*[:–-]\s*(\d{1,2}))?\s*\.?$/u;
const numericDate = /(\d{2})\.(\d{2})\.(\d{4})/u;

const seasonOf = (isoDate: string): string => {
    const year = Number(isoDate.slice(0, 4));
    const start = Number(isoDate.slice(5, 7)) >= 7 ? year : year - 1;

    return `${start}/${String((start + 1) % 100).padStart(2, '0')}`;
};

const competitionOf = (text: string): string | undefined => {
    if (/35\s*\+|мастер/iu.test(text)) {
        return 'Masters 35+';
    }

    return Option.fromNullishOr(/(\d)[\s-]*(?:а?я\s*)?(?:лиг|liga)/iu.exec(text)).pipe(
        Option.map(level => `${level[1]}. Liga`),
        Option.getOrUndefined
    );
};

const isEdgeCharacter = (character: string): boolean => /[\s.\-–:/]/u.test(character);

const cleanTeam = (value: string): string => {
    const characters = value.match(/./gsu) ?? [];
    const first = characters.findIndex(character => !isEdgeCharacter(character));
    const last = characters.findLastIndex(character => !isEdgeCharacter(character));

    return first === -1
        ? ''
        : characters
              .slice(first, last + 1)
              .join('')
              .replaceAll(/\s+/gu, ' ');
};

const resolveLocalDate = (text: string, postedDate: string): string => {
    const numeric = numericDate.exec(text);
    const isNumericValid = isDefined(numeric) && isCalendarDate(Number(numeric[3]), Number(numeric[2]), Number(numeric[1]));
    const playedOn = isNumericValid ? `${numeric[3]}-${numeric[2]}-${numeric[1]}` : resolveGameDate(text, postedDate).date;
    const yearTypo = playedOn < addDays(postedDate, -60) ? `${postedDate.slice(0, 4)}${playedOn.slice(4)}` : playedOn;

    return yearTypo > postedDate ? postedDate : yearTypo;
};

const scoreOf = (pairing: RegExpExecArray, following: readonly string[]): Option.Option<{ goalsLeft: number; goalsRight: number }> =>
    isDefined(pairing[3])
        ? Option.some({ goalsLeft: Number(pairing[3]), goalsRight: Number(pairing[4]) })
        : Option.fromNullishOr(following.map(candidate => scorePattern.exec(candidate)).find(match => isDefined(match))).pipe(
              Option.map(match => ({ goalsLeft: Number(match[1]), goalsRight: Number(match[2]) }))
          );

interface Pairing {
    readonly match: RegExpExecArray;
    readonly left: string;
    readonly right: string;
    readonly home: boolean;
}

const isTeamName = (side: string): boolean => /\p{L}/u.test(side) || /\d{3,}/u.test(side);

const scoreLabel = /сч[её]т|full ?time|итог|финал|score/iu;

const parsePairing = (line: string): Option.Option<{ match: RegExpExecArray; left: string; right: string }> =>
    Option.fromNullishOr(pairingPattern.exec(line)).pipe(
        Option.map(match => ({
            match,
            left: cleanTeam((match[1] ?? '').split(':').at(-1) ?? ''),
            right: cleanTeam(match[2] ?? '')
        })),
        Option.filter(({ left, right }) => isTeamName(left) && isTeamName(right))
    );

const pairingOf = (line: string, isOurs: (side: string) => boolean): Option.Option<Pairing> =>
    parsePairing(line).pipe(
        Option.flatMap(({ match, left, right }) => {
            const home = isOurs(left);

            return home === isOurs(right) ? Option.none() : Option.some({ match, left, right, home });
        })
    );

const untilNextPairing = (following: readonly string[]): readonly string[] => {
    const next = following.findIndex(line => !scoreLabel.test(line) && Option.isSome(parsePairing(line)));

    return next === -1 ? following : following.slice(0, next);
};

const fixtureFromLine = (context: FixtureContext, lines: readonly string[], index: number): Option.Option<FixtureFactInterface> =>
    pairingOf(lines[index] ?? '', context.isOurs).pipe(
        Option.flatMap(({ match, left, right, home }) =>
            scoreOf(match, untilNextPairing(lines.slice(index + 1, index + 4))).pipe(
                Option.map(({ goalsLeft, goalsRight }) => {
                    const ours = normalizeAlias(home ? left : right);
                    const squad =
                        context.squads.find(
                            candidate => matchesAny(context.text, candidate.context) || matchesAny(ours, candidate.regexes)
                        ) ?? context.squads.at(-1);

                    return {
                        messageId: context.message.id,
                        localDate: context.localDate,
                        squadName: squad?.name ?? 'Team',
                        competition: competitionOf(context.text),
                        season: seasonOf(context.localDate),
                        opponent: home ? right : left,
                        goalsFor: home ? goalsLeft : goalsRight,
                        goalsAgainst: home ? goalsRight : goalsLeft,
                        home
                    };
                })
            )
        )
    );

export const makeFixtureExtractor = (config: typeof CommunitySettingsSchema.fields.ingest.schema.Type, organizers: ReadonlySet<string>) => {
    const squads = config.squads.map(squad => ({
        name: squad.name,
        regexes: compilePatterns(squad.patterns),
        context: compilePatterns(squad.contextPatterns)
    }));
    const isOurs = (side: string): boolean => squads.some(squad => matchesAny(normalizeAlias(side), squad.regexes));

    return (message: TelegramMessageType): FixtureFactInterface[] =>
        organizerPost(message, organizers).pipe(
            Option.filter(({ text }) => text.length <= maxMessageLength),
            Option.map(({ text, sentAt }) => {
                const context = {
                    message,
                    text,
                    localDate: resolveLocalDate(text, instantToLocalDate(sentAt, config.timeZone)),
                    squads,
                    isOurs
                };
                const lines = text
                    .split(/\n|\s\/\s|\.\s+/u)
                    .map(line => line.trim())
                    .filter(line => isNotEmptyString(line));

                return lines.flatMap((_line, index) => fixtureFromLine(context, lines, index).pipe(Option.toArray));
            }),
            Option.getOrElse((): FixtureFactInterface[] => [])
        );
};
