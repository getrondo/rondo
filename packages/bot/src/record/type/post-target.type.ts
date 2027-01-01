import type { CommunityService } from '@rondo/core';
import type * as Effect from 'effect/Effect';

export type PostTargetType = Effect.Success<ReturnType<CommunityService['Service']['linkedChatsOf']>>[number];
