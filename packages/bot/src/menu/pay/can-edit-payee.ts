import { Access } from '@rondo/core/access/admin-access';
import { approverOf } from '@rondo/core/community/group-settings';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import type { MenuUser } from '../screen.interface';

// The approver and the owners change the details, and with no approver any admin may
export const canEditPayee = Effect.fn('Bot.canEditPayee')(function* (user: MenuUser) {
    const access = yield* Access;
    const approver = yield* approverOf(user.communityId);

    return (
        access.ownerTgUserIds.has(user.tgUserId) ||
        Option.match(approver, { onNone: () => true, onSome: found => found.tgUserId === user.tgUserId })
    );
});
