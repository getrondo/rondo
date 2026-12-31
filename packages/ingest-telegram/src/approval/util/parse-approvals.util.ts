import { isNotEmptyString, isDefined } from '@rnw-community/shared';
import { ApprovalRowSchema, type CommunitySettingsSchema } from '@rondo/contracts';
import { nicknameOf } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import type { ApprovalRowInterface } from '../interface/approval-row.interface.ts';

const decodeRow = Schema.decodeUnknownEffect(ApprovalRowSchema);

export const parseApprovals = Effect.fn('Approvals.parseApprovals')(function* (
    file: string,
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type
) {
    const rows = [];

    for (const line of file.split('\n').filter(value => isNotEmptyString(value.trim()))) {
        const [raw, tgUserId, messageId, date, chatId] = line.split('|').map(part => part.trim());
        const row = yield* decodeRow({ raw, tgUserId, messageId, date, ...(isDefined(chatId) ? { chatId } : {}) });
        rows.push(row);
    }

    return rows.map(({ raw, ...row }): ApprovalRowInterface => Object.assign(row, nicknameOf(raw, config)));
});
