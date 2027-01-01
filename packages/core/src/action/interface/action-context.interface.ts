import type { GroupTargetInterface } from '../../@generic/interface/group-target.interface.ts';
import type { CommunityIdType, PersonIdType, LocaleEnum } from '@rondo/contracts';
import type * as Option from 'effect/Option';

export interface ActionContextInterface {
    readonly communityId: CommunityIdType;
    readonly timezone: string;
    readonly group: Option.Option<GroupTargetInterface>;
    readonly groupLocale: `${LocaleEnum}`;
    readonly actorPersonId: PersonIdType | null;
    readonly requester?: bigint;
}
