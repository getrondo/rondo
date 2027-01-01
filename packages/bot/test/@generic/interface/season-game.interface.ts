import type { PastGameInterface } from '@rondo/core';

export interface SeasonGameInterface extends PastGameInterface {
    readonly kind: 'usual' | 'one-off' | 'new-place';
}
