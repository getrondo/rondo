import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { CommunitySettingsSchema } from '@rondo/contracts';
import {
    DbService,
    community,
    homeColour,
    person,
    playerProfile,
    rating,
    session,
    signup,
    team,
    teamColor,
    teamMember,
    telegramAccount
} from '@rondo/db';
import { and, asc, eq, inArray, lt, ne } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';

import { badgeOfColour } from '../@generic/util/badge-of-colour.util.ts';
import { badgeOfRow } from '../@generic/util/badge-of-row.util.ts';
import { affinitiesOf } from '../balance/util/affinities-of.util.ts';
import { habitsOf } from '../balance/util/habits-of.util.ts';
import { SquadService } from '../lineup/service/squad.service.ts';
import { primaryAccount } from '../person/util/primary-account.util.ts';
import { SessionService } from '../session/service/session.service.ts';

import { unknownRating } from './rate-result';

import type { ColouredRowInterface } from '../balance/interface/coloured-row.interface.ts';
import type { SolverPlayerInterface } from '../balance/interface/solver-player.interface.ts';
import type { TeamInputs, TeamMember, TeamSettings, Tier } from './interface/team-inputs.interface';

const seededSigma = 5;
const tierLevels: Readonly<Record<Tier, number>> = { new: 3, normal: 5, strong: 8 };

export const tierLevel = (tier: Tier): number => tierLevels[tier];

const tierOfLevel = (level: number): Tier => {
    if (level <= tierLevels.new) {
        return 'new';
    }

    return level >= 7 ? 'strong' : 'normal';
};

const decodeSettings = Schema.decodeUnknownOption(CommunitySettingsSchema.mapFields(Struct.pick(['teams'])));

export const teamSettingsOf = Effect.fn('Core.teamSettingsOf')(function* (communityId: string) {
    const db = yield* DbService;
    const [row] = yield* db.select({ settings: community.settings }).from(community).where(eq(community.id, communityId));
    const teams = decodeSettings(row?.settings).pipe(Option.flatMap(settings => Option.fromNullishOr(settings.teams)));

    return {
        leadMinutes: Option.match(teams, { onNone: () => 60, onSome: value => value.leadMinutes ?? 60 }),
        showHandles: Option.exists(teams, value => value.showHandles ?? false)
    } satisfies TeamSettings;
});

export const ratingsOf = Effect.fn('Core.ratingsOf')(function* (activityId: string, personIds: readonly string[]) {
    const db = yield* DbService;
    const ratings = isNotEmptyArray(personIds)
        ? yield* db
              .select()
              .from(rating)
              .where(and(eq(rating.activityId, activityId), inArray(rating.personId, [...personIds])))
        : [];
    const seedOf = new Map(ratings.filter(row => row.model === 'organizer_seed').map(row => [row.personId, row.mu]));
    const learned = new Map(ratings.filter(row => row.model === 'openskill_pl').map(row => [row.personId, row]));
    const strengthOf = (personId: string) => {
        const known = learned.get(personId);
        const seed = seedOf.get(personId);

        if (isDefined(known)) {
            return { mu: known.mu, sigma: known.sigma };
        }

        return isDefined(seed) ? { mu: unknownRating.mu + 2 * (seed - tierLevels.normal), sigma: seededSigma } : unknownRating;
    };

    return { seedOf, strengthOf, hasLevels: seedOf.size + learned.size > 0 };
});

export const membersOf = Effect.fn('Core.membersOf')(function* (sessionId: string, activityId: string) {
    const squadService = yield* SquadService;

    const db = yield* DbService;
    const account = primaryAccount(db, sessionId);
    const rows = yield* db
        .select({
            personId: signup.personId,
            displayName: person.displayName,
            isGuest: signup.isGuest,
            hostId: signup.guestOfPersonId,
            role: signup.role,
            tgUserId: account.tgUserId,
            username: telegramAccount.username
        })
        .from(signup)
        .innerJoin(person, eq(person.id, signup.personId))
        .leftJoin(account, eq(account.personId, signup.personId))
        .leftJoin(telegramAccount, eq(telegramAccount.tgUserId, account.tgUserId))
        .where(and(eq(signup.sessionId, sessionId), eq(signup.status, 'in')))
        .orderBy(asc(signup.createdAt), asc(signup.personId));
    const unsigned = yield* squadService.unsigned(sessionId);
    const all = [...rows, ...unsigned];
    const { seedOf, strengthOf, hasLevels } = yield* ratingsOf(
        activityId,
        all.map(row => row.personId)
    );
    const members = all.map((row): TeamMember => {
        const seed = seedOf.get(row.personId);

        return {
            personId: row.personId,
            displayName: row.displayName,
            isGuest: row.isGuest,
            hostId: row.hostId,
            isGk: row.role === 'gk',
            tgUserId: row.tgUserId ?? null,
            username: row.username ?? null,
            tier: isDefined(seed) ? tierOfLevel(seed) : null
        };
    });
    return { members, strengthOf, hasLevels };
});

const historyRows = Effect.fn('Core.historyRows')(function* (communityId: string, before: string) {
    const db = yield* DbService;
    const rows = yield* db
        .select({
            game: teamMember.sessionId,
            date: session.localDate,
            team: team.ordinal,
            player: teamMember.personId,
            emoji: teamColor.emoji,
            name: teamColor.name
        })
        .from(teamMember)
        .innerJoin(team, eq(team.id, teamMember.teamId))
        .leftJoin(teamColor, eq(teamColor.id, team.colorId))
        .innerJoin(session, eq(session.id, teamMember.sessionId))
        .where(and(eq(session.communityId, communityId), lt(session.localDate, before), ne(session.status, 'cancelled')));

    return rows.map((row): ColouredRowInterface => ({
        game: row.game,
        date: row.date,
        team: row.team,
        player: row.player,
        colour: badgeOfRow({ emoji: row.emoji, name: row.name ?? '' })?.colour ?? null
    }));
});

export const loadTeamInputs = Effect.fn('Core.loadTeamInputs')(function* (communityId: string, sessionId: string) {
    const sessionService = yield* SessionService;

    const db = yield* DbService;
    const game = yield* sessionService.require(communityId, sessionId);
    const [activity] = yield* db.select({ activityId: session.activityId }).from(session).where(eq(session.id, sessionId));
    const activityId = activity?.activityId ?? '';
    const { members, strengthOf, hasLevels } = yield* membersOf(sessionId, activityId);
    const ids = members.map(member => member.personId);
    const among = new Set(ids);
    const profiles = isNotEmptyArray(ids)
        ? yield* db
              .select({ personId: person.id, positions: playerProfile.positions, colour: homeColour.colour })
              .from(person)
              .leftJoin(playerProfile, and(eq(playerProfile.personId, person.id), eq(playerProfile.activityId, activityId)))
              .leftJoin(homeColour, and(eq(homeColour.personId, person.id), eq(homeColour.activityId, activityId)))
              .where(inArray(person.id, ids))
        : [];
    const history = yield* historyRows(communityId, game.localDate);
    const { habits, recent, short } = habitsOf(history, game.localDate, among);
    const players = members.map((member): SolverPlayerInterface => {
        const { mu, sigma } = strengthOf(member.personId);
        const positions = profiles.find(row => row.personId === member.personId)?.positions ?? [];

        return {
            id: member.personId,
            strength: mu,
            uncertainty: sigma,
            isGk: member.isGk,
            roles: [
                ...positions.filter(position => position !== 'any' && position !== 'gk').slice(0, 1),
                ...(member.tier === 'new' ? ['new'] : [])
            ],
            hostId: member.hostId,
            shortScore: short.get(member.personId) ?? 0
        };
    });
    const affinities = affinitiesOf(
        history,
        new Map(
            members
                .filter(member => !member.isGuest)
                .map(member => [
                    member.personId,
                    badgeOfColour(profiles.find(row => row.personId === member.personId)?.colour)?.colour ?? null
                ])
        )
    );
    const settings = yield* teamSettingsOf(communityId);

    return {
        game,
        members,
        players,
        habits,
        recent,
        hasLevels,
        history,
        affinities,
        settings
    } satisfies TeamInputs;
});
