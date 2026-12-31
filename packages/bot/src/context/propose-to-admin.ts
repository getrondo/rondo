import { resolveLocale, type ActionSchema } from '@rondo/contracts';
import { ActionSummaryService, ProposalService, NoticePreviewService, type TelegramUserInterface } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { actionContextFor } from './action-context';
import { sendProposal } from './private-chat';

export const proposeToAdmin = Effect.fn('Bot.proposeToAdmin')(function* (
    communityId: string,
    admin: TelegramUserInterface,
    requested: typeof ActionSchema.Type
) {
    const noticePreviewService = yield* NoticePreviewService;
    const actionSummaryService = yield* ActionSummaryService;
    const proposalService = yield* ProposalService;

    const action = yield* actionContextFor(communityId, admin.id).pipe(
        Effect.flatMap(context => noticePreviewService.withNotice(requested, context))
    );
    const locale = resolveLocale(admin.languageCode);
    const summary = yield* actionSummaryService.describe(action, locale, communityId);
    const actionId = yield* proposalService.propose({ communityId, tgUserId: admin.id, action, summary });
    yield* sendProposal(Number(admin.id), locale, { actionId, summary });
});
