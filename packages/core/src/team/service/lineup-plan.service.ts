import { createHash } from 'node:crypto';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { DbService, importedPoll, lineupDelivery, ratingEvent, telegramChat, LineupDeliveryStatusEnum } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { boardLinkOf } from '../../@generic/util/board-link-of.util.ts';
import { CommunityService } from '../../community/service/community.service.ts';
import { publishBusyMs } from '../../lineup/constant/publish-busy-ms.constant.ts';
import { SquadService } from '../../lineup/service/squad.service.ts';
import { PollAudienceService } from '../../signup/service/poll-audience.service.ts';
import { lineupOfDraft } from '../util/lineup-of-draft.util.ts';

import { TeamDraftService } from './team-draft.service.ts';
import { TeamInputService } from './team-input.service.ts';

import type { LineupPlanInterface } from '../interface/lineup-plan.interface.ts';
import type { PlanInputInterface } from '../interface/plan-input.interface.ts';

type Delivery = LineupPlanInterface['deliveries'][number];

const isDueBy = ({
    stored,
    storedText,
    text,
    isRetry,
    isUnsaved
}: {
    readonly stored: Delivery['stored'];
    readonly storedText: string | null;
    readonly text: string;
    readonly isRetry: boolean;
    readonly isUnsaved: boolean;
}): boolean => {
    switch (stored) {
        case 'busy': {
            return false;
        }
        case LineupDeliveryStatusEnum.CLAIMED:
        case LineupDeliveryStatusEnum.UNCERTAIN: {
            return isRetry;
        }
        case LineupDeliveryStatusEnum.SENT: {
            // Posting again also saves the squad if it was lost after the send
            return storedText !== text || isUnsaved;
        }
        case LineupDeliveryStatusEnum.REFUSED:
        case null: {
            return true;
        }
        default: {
            return stored satisfies never;
        }
    }
};

const fingerprintOf = (deliveries: readonly Delivery[], clearsResult: boolean): string =>
    createHash('sha256')
        .update(
            JSON.stringify([
                clearsResult,
                deliveries.map(entry => [
                    String(entry.chatId),
                    entry.topicId,
                    entry.isDue ? entry.html : [entry.stored, entry.token],
                    ...(entry.isDue && isDefined(entry.link) ? [entry.link] : [])
                ])
            ])
        )
        .digest('base64url')
        .slice(0, 8);

export class LineupPlanService extends Context.Service<LineupPlanService>()('@rondo/core/LineupPlanService', {
    make: Effect.gen(function* () {
        const pollAudienceService = yield* PollAudienceService;
        const communityService = yield* CommunityService;
        const db = yield* DbService;
        const squadService = yield* SquadService;
        const teamDraftService = yield* TeamDraftService;
        const teamInputService = yield* TeamInputService;

        const audienceForTeams = Effect.fn('LineupPlanService.audienceForTeams')(function* ({
            communityId,
            sessionId,
            fallback,
            privateChatId
        }: PlanInputInterface) {
            // The chats of the imported polls decide: the groups the bot has, else the admin, never the main group
            const imported = yield* db
                .select({ chatId: importedPoll.chatId })
                .from(importedPoll)
                .where(eq(importedPoll.sessionId, sessionId));
            const ownIds = new Set(imported.flatMap(({ chatId }) => (isDefined(chatId) ? [BigInt(chatId)] : [])));
            const own = (yield* communityService.postingChatsOf(communityId)).filter(chat => ownIds.has(chat.chatId));
            const admin = isDefined(privateChatId) ? [{ chatId: BigInt(privateChatId), topicId: null }] : [];
            const audience = yield* pollAudienceService.noticeTargets(
                sessionId,
                isNotEmptyArray(imported) ? own : Option.toArray(fallback),
                admin
            );
            const isPrivate = audience.some(target => target.chatId > 0n);
            const targets = audience.filter(target => target.chatId < 0n);
            const titles = isNotEmptyArray(targets)
                ? yield* db
                      .select({ chatId: telegramChat.chatId, title: telegramChat.title })
                      .from(telegramChat)
                      .where(eq(telegramChat.communityId, communityId))
                : [];

            return {
                groups: targets.map(target => ({
                    chatId: target.chatId,
                    topicId: target.topicId,
                    title: titles.find(row => row.chatId === target.chatId)?.title ?? ''
                })),
                isPrivate
            };
        });

        const plan = Effect.fn('LineupPlanService.plan')(function* (input: PlanInputInterface) {
            const row =
                input.loaded?.row ??
                (yield* teamDraftService.load(input.sessionId).pipe(
                    Effect.flatMap(found => Effect.fromOption(found)),
                    Effect.catchTag('NoSuchElementError', () => ActionFailedError.make({ failure: { code: 'no_teams' } }))
                ));
            const inputs = input.loaded?.inputs ?? (yield* teamInputService.load(input.communityId, input.sessionId));
            const previous = yield* squadService.publishedPlacement(input.sessionId);
            const { teams, diff, isSquadChanged, post, boardLabel } = lineupOfDraft(inputs, input.state ?? row.state, {
                previous,
                locale: input.locale,
                diffLocale: input.diffLocale ?? input.locale
            });
            const audience = yield* audienceForTeams(input);
            const stored = yield* db.select().from(lineupDelivery).where(eq(lineupDelivery.sessionId, input.sessionId));
            const results = yield* db
                .select({ at: ratingEvent.at })
                .from(ratingEvent)
                .where(eq(ratingEvent.sessionId, input.sessionId))
                .limit(1);
            const clean = post(false);
            const url = yield* boardLinkOf(input.sessionId);
            const isUpdate = stored.some(entry => entry.status === LineupDeliveryStatusEnum.SENT);
            // The admin gets the line-up to forward when the poll went to them or no group of the bot can get it
            const isToAdmin = audience.isPrivate || isEmptyArray(audience.groups);
            const self =
                isToAdmin && isDefined(input.privateChatId) ? [{ chatId: BigInt(input.privateChatId), topicId: null, title: null }] : [];
            const now = yield* DateTime.nowAsDate;
            const deliveries = [...audience.groups, ...self].map((target): Delivery => {
                const found = stored.find(entry => entry.chatId === target.chatId);
                const isBusy =
                    found?.status === LineupDeliveryStatusEnum.CLAIMED && found.updatedAt.getTime() > now.getTime() - publishBusyMs;
                const status = isBusy ? 'busy' : (found?.status ?? null);
                const isPrivate = target.chatId > 0n;
                // A post in another topic of the same chat is a new message, never an edit or a receipt of the old one
                const isSameTopic = (found?.topicId ?? null) === target.topicId;
                const isDue = isDueBy({
                    stored: status,
                    storedText: isSameTopic ? (found?.text ?? null) : null,
                    text: clean,
                    isRetry: isDefined(found) && isNotEmptyString(input.retryToken) && found.token.startsWith(input.retryToken),
                    isUnsaved: isSquadChanged
                });

                return {
                    chatId: target.chatId,
                    topicId: target.topicId,
                    title: target.title,
                    ...(!isPrivate && isDefined(url) ? { link: { text: boardLabel, url } } : {}),
                    html: isPrivate && isUpdate && isDue ? post(true) : clean,
                    text: clean,
                    messageId: isPrivate || !isSameTopic || input.asNewMessage === true ? null : (found?.messageId ?? null),
                    stored: status,
                    token: found?.token ?? null,
                    isDue
                };
            });
            const clearsResult = isNotEmptyArray(results) && isSquadChanged;

            return {
                version: row.version,
                teams,
                deliveries,
                diff,
                isUpdate,
                isRosterProtected: stored.some(
                    entry =>
                        entry.chatId < 0n &&
                        (entry.status === LineupDeliveryStatusEnum.CLAIMED || entry.status === LineupDeliveryStatusEnum.UNCERTAIN)
                ),
                clearsResult,
                fingerprint: fingerprintOf(deliveries, clearsResult)
            } satisfies LineupPlanInterface;
        });

        return { plan };
    })
}) {
    static readonly layer = Layer.effect(LineupPlanService, LineupPlanService.make);
}
