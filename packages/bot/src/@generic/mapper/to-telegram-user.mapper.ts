import { isDefined } from '@rnw-community/shared';

import type { TelegramUserInterface } from '@rondo/core';
import type { UserType } from '@rondo/telegram';

export const toTelegramUser = (user: UserType): TelegramUserInterface => ({
    id: BigInt(user.id),
    firstName: user.first_name,
    ...(isDefined(user.last_name) ? { lastName: user.last_name } : {}),
    ...(isDefined(user.username) ? { username: user.username } : {}),
    ...(isDefined(user.language_code) ? { languageCode: user.language_code } : {})
});
