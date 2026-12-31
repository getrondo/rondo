import type { LoadContextInterface } from './load-context.interface.ts';
import type * as Option from 'effect/Option';

export interface SessionContextInterface extends LoadContextInterface {
    readonly mainChatId: Option.Option<number>;
}
