import { isDefined } from '@rnw-community/shared';
import { DbService } from '@rondo/db';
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

import type { ApprovalType } from '../../chat/type/approval.type.ts';
import type { ClaimInterface } from '../interface/claim.interface.ts';
import type { DeliveryOutcomeInterface } from '../interface/delivery-outcome.interface.ts';
import type { LineupPlanInterface } from '../interface/lineup-plan.interface.ts';
import type { PlanInputInterface } from '../interface/plan-input.interface.ts';

interface PublishOutcome {
    readonly deliveries: readonly DeliveryOutcomeInterface[];
    readonly diff: readonly string[];
}

const waitingOutcome = (delivery: LineupPlanInterface['deliveries'][number]): DeliveryOutcomeInterface => {
    const quiet = delivery.stored === 'claimed' || delivery.stored === 'uncertain' ? 'uncertain' : 'unchanged';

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

const isPosted = (outcome: DeliveryOutcomeInterface): boolean => outcome.status === 'sent' || outcome.status === 'edited';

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
            input: { readonly communityId: string; readonly sessionId: string; readonly actorPersonId: string | null },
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
            yield* lineupRepository.markPublished(input.sessionId, now);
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
            input: Parameters<typeof storeApproved>[0] & { readonly approval: ApprovalType | null },
            squad: Squad,
            claims: readonly ClaimInterface[]
        ) {
            const approved = yield* Ref.make<SquadOutcome | null>(null);
            const approve = storeApproved(input, squad).pipe(Effect.flatMap(outcome => Ref.set(approved, outcome)));
            const delivered: DeliveryOutcomeInterface[] = [];

            for (const claim of claims) {
                const outcome = yield* lineupDeliveryService
                    .deliver({
                        ...input,
                        claim,
                        publishToken: squad.token,
                        onPosted: delivered.some(entry => isPosted(entry)) ? Effect.void : approve
                    })
                    .pipe(
                        Effect.onInterrupt(() =>
                            lineupRepository.interrupt(input.sessionId, claims.slice(delivered.length)).pipe(Effect.orDie)
                        )
                    );
                delivered.push(outcome);
            }

            return delivered.some(entry => isPosted(entry)) && (yield* Ref.get(approved)) === 'changed'
                ? yield* ActionFailedError.make({ failure: { code: 'teams_unsaved' } })
                : delivered;
        });

        const publish = Effect.fn('LineupPublishService.publish')(function* (
            input: PlanInputInterface & {
                readonly version: number;
                readonly fingerprint: string;
                readonly actorPersonId: string | null;
                readonly approval: ApprovalType | null;
            }
        ) {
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
