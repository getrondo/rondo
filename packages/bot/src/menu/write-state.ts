import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { DialogService } from '../dialog/service/dialog.service.ts';

import type { MenuUser } from './screen.interface';

type StateWrite = Pick<Parameters<DialogService['Service']['save']>[0], 'messageId' | 'awaiting' | 'draft'>;

// With an expected revision the write lands only on the row that was loaded, so a late writer changes nothing
export const writeState = Effect.fn('Bot.writeState')(function* (user: MenuUser, state: StateWrite, expected: number | null) {
    const dialogService = yield* DialogService;

    const input = { tgUserId: user.tgUserId, communityId: user.communityId, now: user.now, ...state };

    if (isDefined(expected)) {
        return yield* dialogService.replace(input, expected);
    }

    const saved = yield* dialogService.save(input);

    return Option.fromNullishOr(saved);
});
