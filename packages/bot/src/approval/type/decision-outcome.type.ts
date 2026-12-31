import type { DecisionService } from '@rondo/core';
import type * as Effect from 'effect/Effect';

export type DecisionOutcomeType = Effect.Success<ReturnType<DecisionService['Service']['decide']>>;
