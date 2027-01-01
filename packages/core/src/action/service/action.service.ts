import { isDefined } from '@rnw-community/shared';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { AliasLinkService } from '../../alias/service/alias-link.service.ts';
import { AccessService } from '../../community/service/access.service.ts';
import { PersonMergeService } from '../../person/service/person-merge.service.ts';
import { PersonService } from '../../person/service/person.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { PollClosureService } from '../../signup/service/poll-closure.service.ts';
import { PollService } from '../../signup/service/poll.service.ts';
import { TeamPreferenceService } from '../../team/service/team-preference.service.ts';
import { TeamService } from '../../team/service/team.service.ts';
import { VenueService } from '../../venue/service/venue.service.ts';

import { ActionTargetService } from './action-target.service.ts';
import { SessionActionService } from './session-action.service.ts';

import type { ApprovalType } from '../../chat/type/approval.type.ts';
import type { ActionContextInterface } from '../interface/action-context.interface.ts';
import type { PersonIdType, CommunityIdType, ActionResultSchema, ActionSchema } from '@rondo/contracts';

type ExecutionResult = Exclude<typeof ActionResultSchema.Type, { readonly failure: unknown } | { readonly told: true }>;

const peopleIn = (action: typeof ActionSchema.Type): readonly PersonIdType[] => {
    if (action._tag === 'merge_people') {
        return [action.fromPersonId, action.intoPersonId];
    }

    return 'personId' in action ? [action.personId] : [];
};

interface Decision<Failure, Requirements> {
    readonly tgUserId: bigint;
    readonly approval: Extract<ApprovalType, { _tag: 'approver' }>;
    readonly summary: string;
    readonly settle: (result: ExecutionResult) => Effect.Effect<void, Failure, Requirements>;
}

export class ActionService extends Context.Service<ActionService>()('@rondo/core/ActionService', {
    make: Effect.gen(function* () {
        const aliasLinkService = yield* AliasLinkService;
        const personService = yield* PersonService;
        const sessions = yield* SessionService;
        const venueService = yield* VenueService;
        const sessionActions = yield* SessionActionService;
        const targets = yield* ActionTargetService;
        const teamService = yield* TeamService;
        const preferences = yield* TeamPreferenceService;
        const pollClosureService = yield* PollClosureService;
        const personMergeService = yield* PersonMergeService;
        const pollService = yield* PollService;
        const accessService = yield* AccessService;

        const requireScope = Effect.fn('ActionService.requireScope')(function* (
            action: typeof ActionSchema.Type,
            communityId: CommunityIdType
        ) {
            if (!(yield* personService.belongTo(communityId, peopleIn(action)))) {
                return yield* ActionFailedError.make({ failure: { code: 'person_not_found' } });
            }

            if ('sessionId' in action && isDefined(action.sessionId)) {
                yield* sessions.require(communityId, action.sessionId);
            }

            if ('aliasId' in action) {
                yield* aliasLinkService.requireAlias(communityId, action.aliasId);
            }

            if ('venueId' in action && isDefined(action.venueId)) {
                const found = yield* venueService.require(communityId, action.venueId);

                if (action._tag !== 'update_venue' && found.status !== 'active') {
                    return yield* ActionFailedError.make({ failure: { code: 'venue_unused' } });
                }
            }

            return action;
        });

        const executeAction = Effect.fn('ActionService.executeAction')(function* (
            action: Exclude<typeof ActionSchema.Type, { _tag: 'announce_session' }>,
            context: ActionContextInterface,
            approval: Extract<ApprovalType, { _tag: 'approver' }>
        ) {
            const { actorPersonId, communityId, groupLocale: locale } = context;
            switch (action._tag) {
                case 'create_session': {
                    return { sessionId: yield* sessionActions.createFrom(action, context) };
                }
                case 'update_session':
                case 'cancel_session': {
                    return yield* sessionActions.change(action, context, approval);
                }
                case 'publish_teams': {
                    return yield* teamService
                        .execute(action, {
                            communityId,
                            locale,
                            actorPersonId,
                            approval,
                            privateChatId: isDefined(context.requester) ? Number(context.requester) : null,
                            fallback: context.group
                        })
                        .pipe(Effect.as({ sessionId: action.sessionId }));
                }
                case 'delete_session': {
                    return yield* sessionActions.remove(action, context, approval);
                }
                case 'close_poll': {
                    yield* pollClosureService.requireClosed(action.sessionId, { ...approval, closes: action.closes, isClosure: true });

                    return { sessionId: action.sessionId };
                }
                case 'forward_poll': {
                    return yield* sessionActions.forward(action, context, approval);
                }
                case 'merge_people': {
                    return yield* personMergeService
                        .merge({ ...action, communityId, actorPersonId, decidedBy: approval.tgUserId })
                        .pipe(Effect.as({ personId: action.intoPersonId }));
                }
                case 'link_alias': {
                    return yield* aliasLinkService
                        .linkAlias({ ...action, communityId, actorPersonId })
                        .pipe(Effect.as({ personId: action.personId }));
                }
                case 'unlink_alias': {
                    return yield* aliasLinkService
                        .unlinkAlias({ ...action, communityId, actorPersonId })
                        .pipe(Effect.as({ aliasId: action.aliasId }));
                }
                case 'rename_person': {
                    return yield* personService
                        .rename({ ...action, communityId, actorPersonId })
                        .pipe(Effect.as({ personId: action.personId }));
                }
                case 'grant_admin': {
                    return yield* accessService
                        .grant({ communityId, personId: action.personId, grantedBy: actorPersonId })
                        .pipe(Effect.as({ personId: action.personId }));
                }
                case 'set_rating': {
                    return yield* preferences
                        .setSeedRating({ ...action, communityId, actorPersonId })
                        .pipe(Effect.as({ personId: action.personId }));
                }
                case 'create_person': {
                    const personId = yield* personService.create({ displayName: action.displayName, communityId, actorPersonId });

                    return { personId } satisfies ExecutionResult;
                }
                case 'create_venue': {
                    const { _tag, ...details } = action;
                    const venueId = yield* venueService.create({ ...details, communityId, actorPersonId });

                    return { venueId } satisfies ExecutionResult;
                }
                case 'update_venue': {
                    const { _tag, venueId, ...patch } = action;
                    yield* venueService.update({ communityId, venueId, patch, actorPersonId });

                    return { venueId } satisfies ExecutionResult;
                }
                default: {
                    return action satisfies never;
                }
            }
        });

        const run = Effect.fn('ActionService.run')(function* <Failure, Requirements>(
            action: typeof ActionSchema.Type,
            context: ActionContextInterface,
            { tgUserId, approval, summary, settle }: Decision<Failure, Requirements>
        ) {
            if (!(yield* accessService.isAdminOf(tgUserId, context.communityId))) {
                return yield* ActionFailedError.make({ failure: { code: 'not_admin' } });
            }

            yield* requireScope(action, context.communityId);
            yield* targets.requireKickoff(action, context);

            if ('chatId' in action && isDefined(action.chatId)) {
                yield* targets.linkedTarget(context, action, tgUserId);
            }

            if (action._tag === 'announce_session' || (action._tag === 'create_session' && action.announce)) {
                const group = yield* targets.linkedTarget(context, action, tgUserId);
                const prepare =
                    action._tag === 'create_session' ? sessionActions.createFrom(action, context) : Effect.succeed(action.sessionId);

                const { communityId } = context;
                return yield* pollService.publish({
                    communityId,
                    group,
                    approval,
                    note: action.note,
                    approvedSummary: summary,
                    prepare,
                    settle
                });
            }

            const result = yield* executeAction(action, context, approval);
            yield* settle(result);

            return result;
        });

        return { requireScope, run };
    })
}) {
    static readonly layer = Layer.effect(ActionService, ActionService.make);
}
