import {
    ActionSummaryService,
    ActionService,
    ProposalService,
    NoticePreviewService,
    CommunityService,
    SessionService,
    TelegramAccountService,
    TeamService
} from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import type { ActionSchema, CommunityIdSchema, LocaleEnum } from '@rondo/contracts';

export interface ToolScope {
    readonly communityId: typeof CommunityIdSchema.Type;
    readonly tgUserId: bigint;
    readonly locale: `${LocaleEnum}`;
    readonly proposals: { actionId: string; summary: string }[];
}

// The group of now is the one that is shown and approved, so it is stored with the proposal
const withPlace = Effect.fn('Assistant.withPlace')(function* (action: typeof ActionSchema.Type, { communityId, tgUserId }: ToolScope) {
    const communityService = yield* CommunityService;

    const isPoll = action._tag === 'announce_session' || (action._tag === 'create_session' && action.announce);
    if (!isPoll) {
        return action;
    }
    const main = yield* communityService.mainGroupOf(communityId);

    // Without a group now, a group switched on before the ✅ must not receive it
    return Option.isSome(main)
        ? { ...action, chatId: String(main.value.chatId), topicId: main.value.topicId }
        : { ...action, chatId: String(tgUserId) };
});

export const propose = (scope: ToolScope, requested: typeof ActionSchema.Type) =>
    Effect.gen(function* () {
        const actionService = yield* ActionService;
        const noticePreviewService = yield* NoticePreviewService;
        const actionSummaryService = yield* ActionSummaryService;
        const proposalService = yield* ProposalService;

        const communityService = yield* CommunityService;

        yield* actionService.requireScope(requested, scope.communityId);
        const placed = yield* withPlace(requested, scope);
        const action = yield* noticePreviewService.withNotice(placed, {
            communityId: scope.communityId,
            group: yield* communityService.mainGroupOf(scope.communityId),
            groupLocale: yield* communityService.groupLocaleOf(scope.communityId),
            requester: scope.tgUserId
        });
        const summary = yield* actionSummaryService.describe(action, scope.locale, scope.communityId);
        const actionId = yield* proposalService.propose({ communityId: scope.communityId, tgUserId: scope.tgUserId, action, summary });
        scope.proposals.push({ actionId, summary });

        return { status: 'awaiting_admin_confirmation', summary };
    });

export const proposeTeams = Effect.fn('Assistant.proposeTeams')(function* (
    scope: ToolScope,
    input: { readonly sessionId: string; readonly teamCount: number }
) {
    const teamService = yield* TeamService;
    const communityService = yield* CommunityService;
    const telegramAccountService = yield* TelegramAccountService;
    const sessionService = yield* SessionService;

    yield* sessionService.require(scope.communityId, input.sessionId);
    const action = yield* teamService.propose({
        ...input,
        communityId: scope.communityId,
        teams: null,
        locale: yield* communityService.groupLocaleOf(scope.communityId),
        privateChatId: Number(scope.tgUserId),
        fallback: yield* communityService.mainGroupOf(scope.communityId),
        actorPersonId: yield* telegramAccountService.personIdOf(scope.tgUserId)
    });

    return yield* propose(scope, action);
});
