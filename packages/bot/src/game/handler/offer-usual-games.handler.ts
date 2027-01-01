import { isDefined } from '@rnw-community/shared';
import { GameHistoryService, GroupSettingsService, SessionService, instantToLocalDate, localTimeOf } from '@rondo/core';
import { DbService } from '@rondo/db';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { gameOfferScreen } from '../screen/game-offer.screen.ts';
import { GameCreationService } from '../service/game-creation.service.ts';
import { GameDraftService } from '../service/game-draft.service.ts';
import { fromCandidate } from '../util/from-candidate.util.ts';
import { isSelfAudience } from '../util/is-self-audience.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';

export const offerUsualGames = Effect.fn('Bot.offerUsualGames')(function* (now: Date) {
    const db = yield* DbService;
    const history = yield* GameHistoryService;
    const settings = yield* GroupSettingsService;
    const sessions = yield* SessionService;
    const { loadNewGameData } = yield* GameCreationService;
    const { prepareDraft, previewOf } = yield* GameDraftService;
    const { claimOffer } = yield* DialogService;
    const { showScreen } = yield* PrivateChatService;
    const offers = yield* history.dueOffers(now);

    const send = Effect.fn('Bot.offerUsualGame')(function* (offer: (typeof offers)[number]) {
        const { communityId, timezone, startsAt } = offer;
        const admin = yield* settings.approverOf(communityId);
        if (Option.isNone(admin)) {
            return;
        }
        const { tgUserId, communityName } = admin.value;
        const user: MenuUserInterface = {
            communityId,
            ...(isDefined(communityName) ? { communityName } : {}),
            timezone,
            tgUserId,
            chatId: Number(tgUserId),
            locale: admin.value.locale,
            now,
            today: instantToLocalDate(now, timezone),
            nowTime: localTimeOf(now, timezone)
        };
        const data = yield* loadNewGameData(user);
        const draft = fromCandidate(offer, { ...data, lastChatId: null }, null);
        if (isSelfAudience(draft, data)) {
            return;
        }
        const prepared = yield* prepareDraft(user, draft, data);
        if (!isDefined(prepared.summary)) {
            return;
        }
        const preview = yield* previewOf(user, prepared);
        if (!isDefined(preview.poll)) {
            return;
        }
        const screen = gameOfferScreen({ user, draft: prepared, data, startsAt, preview });
        const claimed = yield* db.withCommunityLock(
            { id: communityId },
            Effect.gen(function* () {
                const existing = yield* sessions.findSameGame({ ...offer, offered: true });
                return Option.isNone(existing) && (yield* claimOffer(user, offer, prepared));
            })
        );
        if (claimed) {
            yield* showScreen(user.chatId, null, screen);
        }
    });
    yield* Effect.all(
        Array.from(offers, offer =>
            send(offer).pipe(
                Effect.catchCause(cause => Effect.logError('game_offer_failed', failureDetails(cause), { communityId: offer.communityId }))
            )
        ),
        { concurrency: 1, discard: true }
    );
});
