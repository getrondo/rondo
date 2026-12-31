import { isDefined } from '@rnw-community/shared';
import { resolveLocale } from '@rondo/contracts';
import { localTimeOf, instantToLocalDate, AccessService, CommunityService } from '@rondo/core';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import type { MenuUser } from './screen.interface';
import type { UserType } from '@rondo/telegram';

export const menuUserOf = Effect.fn('Bot.menuUserOf')(function* (from: UserType) {
    const accessService = yield* AccessService;
    const communityService = yield* CommunityService;

    const tgUserId = BigInt(from.id);
    const [communityId] = yield* accessService.communityIdsOf(tgUserId);

    if (!isDefined(communityId)) {
        return Option.none<MenuUser>();
    }

    const profile = yield* communityService.profile(communityId);
    const timezone = Option.match(profile, { onNone: () => 'Europe/Vienna', onSome: value => value.timezone });
    const now = yield* DateTime.nowAsDate;

    return Option.some<MenuUser>({
        tgUserId,
        chatId: from.id,
        communityId,
        locale: resolveLocale(from.language_code),
        now,
        today: instantToLocalDate(now, timezone),
        nowTime: localTimeOf(now, timezone),
        timezone
    });
});
