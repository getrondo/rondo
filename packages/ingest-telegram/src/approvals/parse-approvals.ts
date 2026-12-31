import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { ApprovalRowSchema, type CommunitySettingsSchema } from '@rondo/contracts';
import { nicknameOf } from '@rondo/core/extract/extract-lineup';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

export interface ApprovalRow extends Omit<typeof ApprovalRowSchema.Type, 'raw'> {
    readonly nickname: string;
    readonly aliasNorm: string;
}

const decodeRow = Schema.decodeUnknownEffect(ApprovalRowSchema);

export const parseApprovals = Effect.fn('Approvals.parseApprovals')(function* (
    file: string,
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type
) {
    const rows = yield* Effect.all(
        file
            .split('\n')
            .filter(line => isNotEmptyString(line.trim()))
            .map(line => {
                const [raw, tgUserId, messageId, date, chatId] = line.split('|').map(part => part.trim());

                return decodeRow({ raw, tgUserId, messageId, date, ...(isDefined(chatId) ? { chatId } : {}) });
            })
    );

    return rows.map(({ raw, ...row }): ApprovalRow => Object.assign(row, nicknameOf(raw, config)));
});
