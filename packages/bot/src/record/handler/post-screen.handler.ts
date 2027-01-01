import { isDefined } from '@rnw-community/shared';
import { digestOf, PostDeliveryService, GroupSettingsService, SessionService, ActionFailedError, postStateOf } from '@rondo/core';
import { GamePostKindEnum } from '@rondo/db';
import { escapeHtml } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { postScreenIn } from '../screen/post-screen-in.screen.ts';
import { RecordPostService } from '../service/record-post.service.ts';
import { backRow } from '../util/back-row.util.ts';
import { placeOf } from '../util/place-of.util.ts';
import { recordText } from '../util/record-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { SessionIdType } from '@rondo/contracts';

export const postScreen = Effect.fn('Bot.postScreen')(function* ({
    user,
    sessionId,
    op,
    place,
    token
}: {
    readonly user: MenuUserInterface;
    readonly sessionId: SessionIdType;
    readonly op: string;
    readonly token?: string | undefined;
    readonly place?: string | undefined;
}) {
    const { postTargetOf, previewMemory, nearest, renderRecord } = yield* RecordPostService;

    const postDeliveryService = yield* PostDeliveryService;
    const groupSettingsService = yield* GroupSettingsService;
    const sessionService = yield* SessionService;

    const game = yield* sessionService.require(user.communityId, sessionId);
    const target = yield* postTargetOf(user.communityId, sessionId);
    const approver = yield* groupSettingsService.approverOf(user.communityId);

    if (!Option.exists(approver, ({ tgUserId }) => tgUserId === user.tgUserId)) {
        const name = Option.match(approver, { onNone: () => '…', onSome: found => found.name });

        return {
            text: recordText(user.locale, 'postApprover', { name: escapeHtml(name) }),
            keyboard: [backRow(user, sessionId)]
        } satisfies ScreenInterface;
    }

    if (user.now < game.startsAt) {
        return yield* ActionFailedError.make({ failure: { code: 'game_not_started' } });
    }

    const hasChoice = op === 'rs' && isDefined(token);
    if (op === 'rp' || place !== (hasChoice ? digestOf(placeOf(target)) : placeOf(target))) {
        const row = yield* postDeliveryService.rowOf(sessionId);

        const state = postStateOf(row, user.now);
        const memory = state === 'none' && !isDefined(row?.memoryMonth) ? yield* previewMemory(game) : null;

        return postScreenIn({ user, game, target, state, memory });
    }

    const { state, omitted } = yield* postDeliveryService
        .posts(GamePostKindEnum.RECORD, renderRecord)
        .publishPost({
            sessionId,
            target,
            approval: { _tag: 'approver', tgUserId: user.tgUserId },
            isAgain: op === 'rt',
            checkMemory: hasChoice ? nearest(game, token) : null,
            now: user.now
        })
        .pipe(Effect.catchTag('TelegramApiError', () => ActionFailedError.make({ failure: { code: 'telegram_refused' } })));

    return postScreenIn({ user, game, target, state, omitted });
});
