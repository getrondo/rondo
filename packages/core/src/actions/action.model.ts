import type { GroupTarget } from '../interface/group-target.interface';
import type { LocaleEnum } from '@rondo/contracts';
import type * as Option from 'effect/Option';

export interface ActionContext {
    readonly communityId: string;
    readonly timezone: string;
    readonly group: Option.Option<GroupTarget>;
    readonly groupLocale: `${LocaleEnum}`;
    readonly actorPersonId: string | null;
    readonly requester?: bigint;
}
