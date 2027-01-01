import { isDefined } from '@rnw-community/shared';
import { LineupDeliveryStatusEnum } from '@rondo/db';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { plainText } from '../../@generic/util/plain-text.util.ts';
import { coloursOf } from '../util/colours-of.util.ts';
import { solvedTeams } from '../util/solved-teams.util.ts';
import { syncRoster } from '../util/sync-roster.util.ts';
import { withChange } from '../util/with-change.util.ts';

import { LineupPlanService } from './lineup-plan.service.ts';
import { LineupPublishService } from './lineup-publish.service.ts';
import { TeamDraftService } from './team-draft.service.ts';
import { TeamInputService } from './team-input.service.ts';

import type { ApprovalType } from '../../chat/type/approval.type.ts';
import type { PlanInputInterface } from '../interface/plan-input.interface.ts';
import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';
import type { SessionIdType, PersonIdType, ActionSchema, DraftStateSchema } from '@rondo/contracts';

type TeamContext = Pick<PlanInputInterface, 'communityId' | 'locale' | 'privateChatId' | 'fallback'> & {
    readonly actorPersonId: PersonIdType | null;
};

type ProposedTeam = (typeof ActionSchema.cases.publish_teams.Type)['teams'][number];

const withProposed = (
    inputs: TeamInputsInterface,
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

export class TeamService extends Context.Service<TeamService>()('@rondo/core/TeamService', {
    make: Effect.gen(function* () {
        const teamDraftService = yield* TeamDraftService;
        const teamInputService = yield* TeamInputService;
        const lineupPlanService = yield* LineupPlanService;
        const lineupPublishService = yield* LineupPublishService;

        const propose = Effect.fn('TeamService.propose')(function* (
            input: TeamContext & {
                readonly sessionId: SessionIdType;
                readonly teams: readonly ProposedTeam[] | null;
                readonly teamCount: number | null;
            }
        ) {
            const opened = yield* teamDraftService.open(input.communityId, input.sessionId, input.actorPersonId);
            const teams = input.teams ?? solvedTeams(opened.inputs, opened.row.state.colours, input.teamCount);
            const plan = yield* lineupPlanService.plan({
                ...input,
                loaded: opened,
                state: withProposed(opened.inputs, opened.row.state, teams)
            });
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

        const execute = Effect.fn('TeamService.execute')(function* (
            action: typeof ActionSchema.cases.publish_teams.Type,
            context: TeamContext & { readonly approval: ApprovalType }
        ) {
            const inputs = yield* teamInputService.load(context.communityId, action.sessionId);
            const roster = inputs.members.map(member => member.personId);
            const change = yield* teamDraftService.change(
                { sessionId: action.sessionId, version: action.version, key: 'assistant', actorPersonId: context.actorPersonId },
                state => Effect.succeed(syncRoster(withProposed(inputs, state, action.teams), roster))
            );

            const tag = change._tag;
            switch (tag) {
                case 'repeat':
                case 'stale': {
                    return yield* ActionFailedError.make({ failure: { code: 'lineup_changed' } });
                }
                case 'changed': {
                    break;
                }
                default: {
                    return tag satisfies never;
                }
            }

            const published = yield* lineupPublishService.publish({
                ...context,
                sessionId: action.sessionId,
                version: change.row.version,
                fingerprint: action.fingerprint
            });
            const missed = published.deliveries.find(({ status }) => {
                switch (status) {
                    case LineupDeliveryStatusEnum.SENT:
                    case 'edited':
                    case 'unchanged': {
                        return false;
                    }
                    case LineupDeliveryStatusEnum.REFUSED:
                    case LineupDeliveryStatusEnum.UNCERTAIN:
                    case 'busy': {
                        return true;
                    }
                    default: {
                        return status satisfies never;
                    }
                }
            });

            return isDefined(missed)
                ? yield* ActionFailedError.make({ failure: missed.failure ?? { code: 'result_uncertain' } })
                : published;
        });

        return { propose, execute };
    })
}) {
    static readonly layer = Layer.effect(TeamService, TeamService.make);
}
