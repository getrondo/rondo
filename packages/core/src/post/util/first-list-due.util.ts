import { SessionStatusEnum } from '@rondo/contracts';
import {
    gamePost,
    GamePostKindEnum,
    LineupDeliveryStatusEnum,
    messageRef,
    MessagePurposeEnum,
    session,
    sentPoll,
    telegramPoll
} from '@rondo/db';
import { inArray, lte, gt, sql } from 'drizzle-orm';

import { requestLeaseMs } from '../../@generic/constant/request-lease-ms.constant.ts';
import { addMillis } from '../../@generic/util/add-millis.util.ts';

const recruiting = [SessionStatusEnum.OPEN, SessionStatusEnum.FULL, SessionStatusEnum.LOCKED];

// A deleted list is also marked refused, but it already has a message reference
export const firstListDue = (now: Date) => sql`
    ${gamePost.kind} = ${GamePostKindEnum.LIST} and ${gamePost.messageId} is null
    and (${gamePost.status} is null or ${gamePost.status} = ${LineupDeliveryStatusEnum.REFUSED})
    and (${gamePost.editingAt} is null or ${lte(gamePost.editingAt, addMillis(now, -requestLeaseMs))})
    and (${gamePost.nextEditAt} is null or ${lte(gamePost.nextEditAt, now)})
    and not exists (select 1 from ${messageRef} where ${messageRef.entityId} = ${gamePost.sessionId}
        and ${messageRef.purpose} = ${MessagePurposeEnum.GAME_CARD})
    and exists (select 1 from ${telegramPoll} join ${session} on ${session.id} = ${telegramPoll.sessionId}
        where ${telegramPoll.sessionId} = ${gamePost.sessionId} and ${sentPoll} and ${telegramPoll.closedAt} is null
        and ${telegramPoll.chatId} = ${gamePost.chatId}
        and ${gt(session.startsAt, now)} and ${inArray(session.status, recruiting)})`;
