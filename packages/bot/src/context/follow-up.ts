import * as Option from 'effect/Option';

import type { AiGateway } from '@rondo/assistant/service/ai-gateway.service';
import type { Access } from '@rondo/core/access/admin-access';
import type { DbService } from '@rondo/db';
import type { TelegramService } from '@rondo/telegram';
import type * as Effect from 'effect/Effect';

export type FollowUp = Option.Option<Effect.Effect<void, never, DbService | TelegramService | AiGateway | Access>>;

export const noFollowUp: FollowUp = Option.none();
