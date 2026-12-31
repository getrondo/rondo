import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { DbService, homeColour, person, rating } from '@rondo/db';
import { and, eq, isNull } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { plainText } from '../@generic/util/plain-text.util.ts';
import { AuditService } from '../audit/service/audit.service.ts';
import { solveColoured } from '../balance/util/solve-coloured.util.ts';
import { SessionService } from '../session/service/session.service.ts';

import { initialState, syncRoster, withChange } from './draft-state';
import { planLineup } from './lineup-plan';
import { publishLineup } from './publish-lineup';
import { changeDraft, coloursOf, openDraft, solverInputFor, usualTeamCount } from './team-draft.service';
import { loadTeamInputs, tierLevel } from './team-inputs';

import type { GroupTargetInterface } from '../@generic/interface/group-target.interface.ts';
import type { ApprovalType } from '../chat/type/approval.type.ts';
import type { TeamInputs, Tier } from './interface/team-inputs.interface';
import type { ActionSchema, BadgeColourEnum, DraftStateSchema, LocaleEnum } from '@rondo/contracts';
import type * as Option from 'effect/Option';

type ProposedTeam = (typeof ActionSchema.cases.publish_teams.Type)['teams'][number];

const solvedTeams = (inputs: TeamInputs, draftColours: readonly string[], teamCount: number | null): ProposedTeam[] => {
    const keepers = inputs.members.filter(member => member.isGk).map(member => member.personId);
    const count = teamCount ?? usualTeamCount(inputs.players.length);
    const empty = initialState({ variants: [], reasons: [], colours: [], keepers });
    const [best] = solveColoured(solverInputFor(inputs, empty, { teamCount: count, proposals: 1 }), {
        colours: coloursOf(inputs, draftColours, count),
        affinities: inputs.affinities
    });
    const nameOf = new Map(inputs.members.map(member => [member.personId, member.displayName]));

    return (best?.teams ?? []).map((members, index): ProposedTeam => ({
        ordinal: index + 1,
        players: members.map(personId => ({ personId, displayName: nameOf.get(personId) ?? '', isGk: keepers.includes(personId) }))
    }));
};

const withProposed = (
    inputs: TeamInputs,
    state: typeof DraftStateSchema.Type,
    teams: readonly ProposedTeam[]
): typeof DraftStateSchema.Type =>
    withChange(state, {
        teams: teams.map(entry => entry.players.map(player => player.personId)),
        keepers: teams.flatMap(entry => entry.players.filter(player => player.isGk).map(player => player.personId)),
        pending: [],
        locks: [],
        colours: coloursOf(inputs, state.colours, teams.length)
    });

export const publishTeamsAction = Effect.fn('Core.publishTeamsAction')(function* (input: {
    readonly communityId: string;
    readonly sessionId: string;
    readonly teams: readonly ProposedTeam[] | null;
    readonly teamCount: number | null;
    readonly locale: `${LocaleEnum}`;
    readonly privateChatId: number | null;
    readonly fallback: Option.Option<GroupTargetInterface>;
    readonly actorPersonId: string | null;
}) {
    const opened = yield* openDraft(input.communityId, input.sessionId, input.actorPersonId);
    const teams = input.teams ?? solvedTeams(opened.inputs, opened.row.state.colours, input.teamCount);
    const plan = yield* planLineup({ ...input, loaded: opened, state: withProposed(opened.inputs, opened.row.state, teams) });
    const due = plan.deliveries.filter(delivery => delivery.isDue);

    return {
        _tag: 'publish_teams',
        sessionId: input.sessionId,
        teams,
        version: opened.row.version,
        fingerprint: plan.fingerprint,
        preview: {
            text: plainText(due[0]?.html ?? ''),
            to: due.map(delivery => (delivery.chatId > 0n ? null : delivery.title)),
            chatIds: due.map(delivery => String(delivery.chatId)),
            clearsResult: plan.clearsResult
        }
    } satisfies typeof ActionSchema.Type;
});

export const executePublishTeams = Effect.fn('Core.executePublishTeams')(function* (
    action: typeof ActionSchema.cases.publish_teams.Type,
    context: {
        readonly communityId: string;
        readonly locale: `${LocaleEnum}`;
        readonly actorPersonId: string | null;
        readonly privateChatId: number | null;
        readonly fallback: Option.Option<GroupTargetInterface>;
        readonly approval: ApprovalType;
    }
) {
    const inputs = yield* loadTeamInputs(context.communityId, action.sessionId);
    const roster = inputs.members.map(member => member.personId);
    const change = yield* changeDraft(
        { sessionId: action.sessionId, version: action.version, key: 'assistant', actorPersonId: context.actorPersonId },
        state => Effect.succeed(syncRoster(withProposed(inputs, state, action.teams), roster))
    );

    if (change._tag !== 'changed') {
        return yield* ActionFailedError.make({ failure: { code: 'lineup_changed' } });
    }

    const published = yield* publishLineup({
        ...context,
        sessionId: action.sessionId,
        version: change.row.version,
        fingerprint: action.fingerprint
    });
    const missed = published.deliveries.find(delivery => !['sent', 'edited', 'unchanged'].includes(delivery.status));

    return isDefined(missed) ? yield* ActionFailedError.make({ failure: missed.failure ?? { code: 'result_uncertain' } }) : published;
});

export const setSeedRating = Effect.fn('Core.setSeedRating')(function* (input: {
    readonly personId: string;
    readonly communityId: string;
    readonly level: number;
    readonly actorPersonId: string | null;
}) {
    const sessionService = yield* SessionService;
    const auditService = yield* AuditService;
    const db = yield* DbService;
    const activityId = yield* sessionService.footballActivity(input.communityId);

    yield* db
        .insert(rating)
        .values({ personId: input.personId, activityId, model: 'organizer_seed', mu: input.level, sigma: 0 })
        .onConflictDoUpdate({ target: [rating.personId, rating.activityId, rating.model], set: { mu: input.level } });
    yield* db
        .delete(rating)
        .where(and(eq(rating.personId, input.personId), eq(rating.activityId, activityId), eq(rating.model, 'openskill_pl')));
    yield* auditService.record({
        communityId: input.communityId,
        actorPersonId: input.actorPersonId,
        action: 'rating.seed',
        entityType: 'person',
        entityId: input.personId
    });
});

export const setTier = (input: {
    readonly personId: string;
    readonly communityId: string;
    readonly tier: Tier;
    readonly actorPersonId: string | null;
}) => setSeedRating({ ...input, level: tierLevel(input.tier) });

export const setHomeColour = Effect.fn('Core.setHomeColour')(function* (input: {
    readonly personId: string;
    readonly communityId: string;
    readonly colour: `${BadgeColourEnum}` | null;
    readonly actorPersonId: string | null;
}) {
    const sessionService = yield* SessionService;
    const auditService = yield* AuditService;
    const db = yield* DbService;
    const { personId, colour } = input;
    const activityId = yield* sessionService.footballActivity(input.communityId);

    if (isDefined(colour)) {
        yield* db.transaction(() =>
            Effect.gen(function* () {
                // An erasure running at the same time waits or is seen: an erased person gets no colour
                const active = yield* db
                    .select({ id: person.id })
                    .from(person)
                    .where(and(eq(person.id, personId), isNull(person.anonymizedAt)))
                    .for('share');

                if (isNotEmptyArray(active)) {
                    yield* db
                        .insert(homeColour)
                        .values({ personId, activityId, colour })
                        .onConflictDoUpdate({ target: [homeColour.personId, homeColour.activityId], set: { colour } });
                }
            })
        );
    } else {
        yield* db.delete(homeColour).where(and(eq(homeColour.personId, personId), eq(homeColour.activityId, activityId)));
    }

    yield* auditService.record({
        communityId: input.communityId,
        actorPersonId: input.actorPersonId,
        action: 'player.home_colour',
        entityType: 'person',
        entityId: personId
    });
});
