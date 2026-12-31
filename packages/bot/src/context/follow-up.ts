import * as Option from 'effect/Option';

import type { DialogService } from '../dialog/service/dialog.service.ts';
import type { AssistantServicesType } from '@rondo/assistant';
import type { CoreServicesType } from '@rondo/core';
import type { DbService } from '@rondo/db';
import type { TelegramService } from '@rondo/telegram';
import type * as Effect from 'effect/Effect';

export type FollowUp = Option.Option<
    Effect.Effect<void, never, DbService | DialogService | CoreServicesType | TelegramService | AssistantServicesType>
>;

export const noFollowUp: FollowUp = Option.none();
