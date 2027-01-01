import type { GamePlanInterface } from '../interface/game-plan.interface.ts';
import type { SessionIdType } from '@rondo/contracts';

export type GameCandidateType =
    | ({ readonly _tag: 'new' } & GamePlanInterface)
    | { readonly _tag: 'announce'; readonly sessionId: SessionIdType; readonly localDate: string; readonly audience: readonly string[] };
