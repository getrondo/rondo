import { isNotEmptyString } from '@rnw-community/shared';

import type { TelegramUserInterface } from '../interface/telegram-user.interface.ts';

export const displayNameOf = (user: TelegramUserInterface): string =>
    [user.firstName, user.lastName].filter(part => isNotEmptyString(part)).join(' ');
