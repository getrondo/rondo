import { isDefined } from '@rnw-community/shared';
import { DbService, LineupDeliveryStatusEnum } from '@rondo/db';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { PublishClaimService } from '../../lineup/service/publish-claim.service.ts';
import { ResultService } from '../../record/service/result.service.ts';
import { LineupRepository } from '../repository/lineup.repository.ts';

import { LineupDeliveryService } from './lineup-delivery.service.ts';
import { LineupPlanService } from './lineup-plan.service.ts';
import { TeamDraftService } from './team-draft.service.ts';

import type { RosterChangeInterface } from '../../signup/interface/roster-change.interface.ts';
import type { ClaimInterface } from '../interface/claim.interface.ts';
import type { DeliveryOutcomeInterface } from '../interface/delivery-outcome.interface.ts';
import type { LineupPlanInterface } from '../interface/lineup-plan.interface.ts';
import type { PlanInputInterface } from '../interface/plan-input.interface.ts';

type Delivery = Parameters<LineupDeliveryService['Service']['deliver']>[0];
type Publication = RosterChangeInterface & Pick<Delivery, 'approval'>;

interface PublishOutcome {
    readonly deliveries: readonly DeliveryOutcomeInterface[];
    readonly diff: readonly string[];
}

const waitingOutcome = (delivery: LineupPlanInterface['deliveries'][number]): DeliveryOutcomeInterface => {
    const quiet =
        delivery.stored === LineupDeliveryStatusEnum.CLAIMED || delivery.stored === LineupDeliveryStatusEnum.UNCERTAIN
            ? LineupDeliveryStatusEnum.UNCERTAIN
            : 'unchanged';

    return {
        chatId: delivery.chatId,
        title: delivery.title,
        status: delivery.isDue || delivery.stored === 'busy' ? 'busy' : quiet,
        failure: null,
        isEdit: false
    };
};

interface Squad {
    readonly plan: LineupPlanInterface;
    readonly token: string;
    readonly before: string;
}

type SquadOutcome = 'stored' | 'taken' | 'closed' | 'changed';

const isPosted = (outcome: DeliveryOutcomeInterface): boolean =>
    outcome.status === LineupDeliveryStatusEnum.SENT || outcome.status === 'edited';

export class LineupPublishService extends Context.Service<LineupPublishService>()('@rondo/core/LineupPublishService', {
    make: Effect.gen(function* () {
        const resultService = yield* ResultService;
        const publishClaimService = yield* PublishClaimService;
        const auditService = yield* AuditService;
        const db = yield* DbService;
        const lineupRepository = yield* LineupRepository;
        const teamDraftService = yield* TeamDraftService;
        const lineupPlanService = yield* LineupPlanService;
        const lineupDeliveryService = yield* LineupDeliveryService;

        const startPublish = Effect.fn('LineupPublishService.startPublish')(function* (
            input: PlanInputInterface & { readonly version: number; readonly fingerprint: string }
        ) {
            yield* teamDraftService.lockedVersion(input.sessionId);
            const plan = yield* lineupPlanService.plan(input);
            const now = yield* DateTime.nowAsDate;

            if (
                plan.version !== input.version ||
                plan.fingerprint !== input.fingerprint ||
                (yield* teamDraftService.isRosterMoved(input.communityId, input.sessionId))
            ) {
                return yield* ActionFailedError.make({ failure: { code: 'lineup_changed' } });
            }

            if (!(yield* lineupDeliveryService.isGameOpen(input.sessionId))) {
                return yield* ActionFailedError.make({ failure: { code: 'game_over' } });
            }

            if (plan.clearsResult && !(yield* resultService.isRevertible(input.sessionId)).isRevertible) {
                return yield* ActionFailedError.make({ failure: { code: 'result_recorded' } });
            }

            const token = yield* publishClaimService.claim(input.sessionId, now);
            const claims: ClaimInterface[] = [];

            for (const delivery of isDefined(token) ? plan.deliveries.filter(entry => entry.isDue) : []) {
                const claimed = yield* lineupRepository.claimDelivery(input.sessionId, delivery, now);

                if (isDefined(claimed)) {
                    claims.push({ delivery, token: claimed });
                }
            }

            return { plan, claims, token, before: yield* resultService.mark(input.sessionId) };
        });

        // Runs in the transaction of the first receipt, so a posted line-up and its squad are never one without the other
        const storeApproved = Effect.fn('LineupPublishService.storeApproved')(function* (
            input: RosterChangeInterface,
            { plan, token, before }: Squad
        ) {
            const now = yield* DateTime.nowAsDate;
            const own = yield* lineupRepository.ownsPublish(input.sessionId, token);

            if (!own) {
                return 'taken' satisfies SquadOutcome;
            }

            if (!(yield* lineupDeliveryService.isGameOpen(input.sessionId))) {
                return 'closed' satisfies SquadOutcome;
            }

            if (
                (yield* resultService.mark(input.sessionId)) !== before ||
                (plan.clearsResult && !(yield* resultService.isRevertible(input.sessionId)).isRevertible)
            ) {
                return 'changed' satisfies SquadOutcome;
            }

            if (plan.clearsResult) {
                yield* resultService.clear(input.sessionId);
            }

            yield* lineupRepository.storeSquad(input.communityId, input.sessionId, plan.teams);
            yield* teamDraftService.protectRoster(input.sessionId, now);
            yield* auditService.record({
                communityId: input.communityId,
                actorPersonId: input.actorPersonId,
                action: 'teams.publish',
                entityType: 'session',
                entityId: input.sessionId,
                diff: { due: plan.deliveries.filter(entry => entry.isDue).length }
            });

            return 'stored' satisfies SquadOutcome;
        });

        const deliverAll = Effect.fn('LineupPublishService.deliverAll')(function* (
            input: Publication,
            squad: Squad,
            claims: readonly ClaimInterface[]
        ) {
            const approved = yield* Ref.make<SquadOutcome | null>(null);
            const approve = storeApproved(input, squad).pipe(Effect.flatMap(outcome => Ref.set(approved, outcome)));
            const delivered: DeliveryOutcomeInterface[] = [];

            for (const claim of claims) {
                const protect = claim.delivery.chatId < 0n ? teamDraftService.protectRoster(input.sessionId) : Effect.void;
                const outcome = yield* lineupDeliveryService
                    .deliver({
                        ...input,
                        claim,
                        publishToken: squad.token,
                        onPosted: delivered.some(entry => isPosted(entry)) ? Effect.void : approve
                    })
                    .pipe(
                        Effect.onInterrupt(() =>
                            db
                                .withCommunityLock(
                                    { id: input.communityId },
                                    protect.pipe(
                                        Effect.andThen(lineupRepository.interrupt(input.sessionId, claims.slice(delivered.length)))
                                    )
                                )
                                .pipe(Effect.orDie)
                        )
                    );
                if (outcome.status === LineupDeliveryStatusEnum.UNCERTAIN && outcome.chatId < 0n) {
                    // The uncertain delivery itself already blocks an undo, so a busy lock must not stop the other groups
                    yield* db.withCommunityLock({ id: input.communityId }, protect).pipe(
                        Effect.tapError(() => Effect.logWarning('roster_protection_failed', { sessionId: input.sessionId })),
                        Effect.ignore
                    );
                }
                delivered.push(outcome);
            }

            return delivered.some(entry => isPosted(entry)) && (yield* Ref.get(approved)) === 'changed'
                ? yield* ActionFailedError.make({ failure: { code: 'teams_unsaved' } })
                : delivered;
        });

        const publish = Effect.fn('LineupPublishService.publish')(function* (input: Parameters<typeof startPublish>[0] & Publication) {
            const { plan, claims, token, before } = yield* db.withCommunityLock({ id: input.communityId }, startPublish(input));
            const delivered = isDefined(token)
                ? yield* deliverAll(input, { plan, token, before }, claims).pipe(
                      Effect.ensuring(lineupRepository.releasePublish(input.sessionId, token))
                  )
                : [];

            return {
                deliveries: plan.deliveries.map(
                    delivery => delivered[claims.findIndex(claim => claim.delivery === delivery)] ?? waitingOutcome(delivery)
                ),
                diff: plan.diff
            } satisfies PublishOutcome;
        });

        return { publish };
    })
}) {
    static readonly layer = Layer.effect(LineupPublishService, LineupPublishService.make);
}
