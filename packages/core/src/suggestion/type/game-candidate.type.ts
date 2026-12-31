import type { GamePlanInterface } from '../interface/game-plan.interface.ts';

export type GameCandidateType =
    | ({ readonly _tag: 'new' } & GamePlanInterface)
    | { readonly _tag: 'announce'; readonly sessionId: string; readonly localDate: string; readonly audience: readonly string[] };
