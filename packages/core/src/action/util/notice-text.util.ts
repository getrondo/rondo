import { isDefined } from '@rnw-community/shared';

import { plainText } from '../../@generic/util/plain-text.util.ts';

import { isMinimumNotice } from './is-minimum-notice.util.ts';
import { promotionText } from './promotion-text.util.ts';

import type { ActionSchema, LocaleEnum } from '@rondo/contracts';

export const noticeText = (
    action: Extract<typeof ActionSchema.Type, { _tag: 'update_session' | 'cancel_session' }>,
    locale: LocaleEnum,
    word: string
): string => {
    const shown = isDefined(action.preview) ? `:\n\n${plainText(action.preview.html)}` : '';
    const promotion = action._tag === 'update_session' && isDefined(action.promotion) ? `\n${promotionText(locale, action).question}` : '';
    if (isMinimumNotice(action)) {
        return `${word}${shown}`;
    }
    return promotion + (action.notify ? ` (${word})${shown}` : '');
};
