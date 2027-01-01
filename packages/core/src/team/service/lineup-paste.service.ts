import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    AliasResolutionEnum,
    SignupStatusEnum,
    type SessionIdType,
    type CommunityIdType,
    type PersonIdType,
    type PasteSchema
} from '@rondo/contracts';
import { DbService, membership, person, personAlias, signup, telegramAccount } from '@rondo/db';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { badgeOfEmoji } from '../../@generic/util/badge-of-emoji.util.ts';
import { normalizeAlias } from '../../@generic/util/normalize-alias.util.ts';
import { extractLineup } from '../../message/util/extract-lineup.util.ts';
import { makeVenueMatcher } from '../../message/util/make-venue-matcher.util.ts';
import { SignupService } from '../../signup/service/signup.service.ts';
import { isSameName } from '../util/is-same-name.util.ts';

import type { RosterChangeInterface } from '../../signup/interface/roster-change.interface.ts';

const keyword = /склад|состав/iu;

const emptyConfig = {
    slug: '',
    name: '',
    timeZone: 'Europe/Vienna',
    organizers: [],
    selfAliases: [],
    venues: [],
    teamColors: [],
    squads: []
};

type PasteMember = (typeof PasteSchema.Type)['teams'][number]['members'][number];

export class LineupPasteService extends Context.Service<LineupPasteService>()('@rondo/core/LineupPasteService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const signupService = yield* SignupService;

        const parse = Effect.fn('LineupPasteService.parse')(function* (text: string, timeZone: string) {
            const sentAt = yield* DateTime.nowAsDate;
            const fact = extractLineup(
                { id: 0, kind: 'message', sentAt, text: keyword.test(text) ? text : `Склади\n${text}`, media: [] },
                { ...emptyConfig, timeZone },
                makeVenueMatcher(emptyConfig)
            );

            return isDefined(fact) && fact.teams.length >= 2 ? fact.teams : null;
        });

        const directory = Effect.fn('LineupPasteService.directory')(function* (communityId: CommunityIdType, sessionId: SessionIdType) {
            const people = yield* db
                .select({
                    personId: person.id,
                    name: person.displayName,
                    tgUserId: telegramAccount.tgUserId,
                    username: telegramAccount.username
                })
                .from(person)
                .innerJoin(membership, and(eq(membership.personId, person.id), eq(membership.communityId, communityId)))
                .leftJoin(telegramAccount, eq(telegramAccount.personId, person.id))
                .where(isNull(person.mergedIntoPersonId));
            const aliases = yield* db
                .select({ personId: personAlias.personId, aliasNorm: personAlias.aliasNorm })
                .from(personAlias)
                .where(
                    and(
                        eq(personAlias.communityId, communityId),
                        inArray(personAlias.resolution, [
                            AliasResolutionEnum.CONFIRMED,
                            AliasResolutionEnum.VOTE,
                            AliasResolutionEnum.SUGGESTED
                        ])
                    )
                );
            const playing = yield* db
                .select({ personId: signup.personId, name: person.displayName })
                .from(signup)
                .innerJoin(person, eq(person.id, signup.personId))
                .where(and(eq(signup.sessionId, sessionId), eq(signup.status, SignupStatusEnum.IN)));

            return { people, aliases, playing };
        });

        // Who a name means: by name or a known alias, players of this game first
        const matcherOf = (known: Effect.Success<ReturnType<typeof directory>>) => {
            const playingIds = new Set(known.playing.map(row => row.personId));

            return (aliasNorm: string): PersonIdType[] => {
                const byName = [...known.playing, ...known.people]
                    .filter(row => normalizeAlias(row.name) === aliasNorm)
                    .map(row => row.personId);
                const byAlias = known.aliases
                    .filter(row => row.aliasNorm === aliasNorm)
                    .flatMap(row => (isDefined(row.personId) ? [row.personId] : []));
                const found = [...new Set([...byName, ...byAlias])];
                const inGame = found.filter(personId => playingIds.has(personId));

                return isNotEmptyArray(inGame) ? inGame : found;
            };
        };

        const lookupName = Effect.fn('LineupPasteService.lookupName')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType,
            name: string
        ) {
            const known = yield* directory(communityId, sessionId);
            const found = matcherOf(known)(normalizeAlias(name));

            return found.map(personId => ({
                personId,
                displayName: [...known.playing, ...known.people].find(row => row.personId === personId)?.name ?? name,
                isPlaying: known.playing.some(row => row.personId === personId)
            }));
        });

        const resolve = Effect.fn('LineupPasteService.resolve')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType,
            teams: NonNullable<Effect.Success<ReturnType<typeof parse>>>
        ) {
            const known = yield* directory(communityId, sessionId);
            const matches = matcherOf(known);
            const labelOf = (personId: PersonIdType): string => {
                const found = known.people.find(row => row.personId === personId) ?? known.playing.find(row => row.personId === personId);
                const handle = known.people.find(row => row.personId === personId && isDefined(row.username))?.username;

                return `${found?.name ?? '?'}${isDefined(handle) ? ` @${handle}` : ''}`;
            };
            const memberOf = (member: (typeof teams)[number]['members'][number]): PasteMember => {
                const mentioned = known.people.find(row => isDefined(member.userId) && row.tgUserId === BigInt(member.userId));
                const found = isDefined(mentioned) ? [mentioned.personId] : matches(member.aliasNorm);

                return {
                    name: member.alias,
                    personId: found.length === 1 ? (found[0] ?? null) : null,
                    candidates: found.length > 1 ? found.slice(0, 6).map(personId => ({ personId, label: labelOf(personId) })) : [],
                    guests: member.guests + (member.guest?.count ?? 0),
                    hostName: member.guest?.host ?? null,
                    isGk: member.isGk,
                    isGuest: isDefined(member.guest)
                };
            };

            return {
                revision: 0,
                teams: teams.map(team => ({
                    colour: badgeOfEmoji(team.emoji)?.colour ?? null,
                    members: team.members.map(member => memberOf(member))
                }))
            } satisfies typeof PasteSchema.Type;
        });

        const apply = Effect.fn('LineupPasteService.apply')(function* (
            change: RosterChangeInterface,
            paste: typeof PasteSchema.Type,
            addUnknown: boolean
        ) {
            const members = paste.teams.flatMap(team => team.members);
            const { waiting } = yield* signupService.join(
                change,
                members.flatMap(member => (isDefined(member.personId) ? [member.personId] : []))
            );
            const hostOf = (name: string | null) =>
                members.find(member => isDefined(name) && isSameName(member.name, name))?.personId ?? null;
            const teams: PersonIdType[][] = [];
            const keepers: PersonIdType[] = [];
            const twice: { readonly name: string; readonly team: number }[] = [];
            const queued: string[] = [];
            const added: { readonly personId: PersonIdType; readonly version: string }[] = [];
            const placeGuests = Effect.fn('LineupPasteService.placeGuests')(function* (host: PersonIdType | null, wanted: number) {
                const existing = isDefined(host) ? yield* signupService.guestsOf(change.sessionId, host) : [];
                const missing = Math.max(0, wanted - existing.length);
                const created =
                    missing > 0 ? yield* signupService.addGuests(change, { hostPersonId: host, count: missing, name: null }) : [];

                added.push(...created);
                return [
                    ...existing.map(row => row.personId),
                    ...created.filter(row => row.status === SignupStatusEnum.IN).map(row => row.personId)
                ].slice(0, wanted);
            });

            const firstTeam = new Map<PersonIdType, number>();
            const fresh = (personIds: readonly PersonIdType[], team: number): PersonIdType[] =>
                personIds.filter(personId => {
                    const isNew = !firstTeam.has(personId);
                    firstTeam.set(personId, firstTeam.get(personId) ?? team);

                    return isNew;
                });

            for (const [index, team] of paste.teams.entries()) {
                const placed: PersonIdType[] = [];

                for (const member of team.members) {
                    const earlier = isDefined(member.personId) ? firstTeam.get(member.personId) : null;

                    if (isDefined(earlier)) {
                        twice.push({ name: member.name, team: earlier });
                    } else if (isDefined(member.personId) && waiting.includes(member.personId)) {
                        queued.push(member.name);
                    } else if (isDefined(member.personId)) {
                        const guests = yield* placeGuests(member.personId, member.guests);
                        placed.push(...fresh([member.personId, ...guests], index));
                    } else if (member.isGuest) {
                        const guests = yield* placeGuests(hostOf(member.hostName), member.guests);
                        placed.push(...fresh(guests, index));
                    } else if (addUnknown) {
                        const [guest] = yield* signupService.addGuests(change, { hostPersonId: null, count: 1, name: member.name });
                        if (isDefined(guest)) {
                            added.push(guest);
                        }
                        placed.push(...fresh(guest?.status === SignupStatusEnum.IN ? [guest.personId] : [], index));
                    }

                    if (member.isGk && isDefined(member.personId) && !isDefined(earlier)) {
                        keepers.push(member.personId);
                    }
                }

                teams.push(placed);
            }

            return {
                teams,
                keepers,
                twice,
                queued,
                added,
                colours: paste.teams.map(team => team.colour)
            };
        });

        return { parse, lookupName, resolve, apply };
    })
}) {
    static readonly layer = Layer.effect(LineupPasteService, LineupPasteService.make);
}
