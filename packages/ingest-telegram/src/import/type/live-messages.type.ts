import type { LiveChatService } from '../service/live-chat.service.ts';
import type * as Effect from 'effect/Effect';

export type LiveMessagesType = Effect.Success<ReturnType<LiveChatService['Service']['liveMessages']>>;
