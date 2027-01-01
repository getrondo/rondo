import type { GroupTargetInterface } from '../../@generic/interface/group-target.interface.ts';
import type { DraftRowInterface } from './draft-row.interface.ts';
import type { TeamInputsInterface } from './team-inputs.interface.ts';
import type { SessionIdType, CommunityIdType, DraftStateSchema, LocaleEnum } from '@rondo/contracts';
import type * as Option from 'effect/Option';

export interface PlanInputInterface {
    readonly communityId: CommunityIdType;
    readonly sessionId: SessionIdType;
    readonly locale: LocaleEnum;
    readonly diffLocale?: LocaleEnum;
    readonly privateChatId: number | null;
    readonly fallback: Option.Option<GroupTargetInterface>;
    readonly state?: typeof DraftStateSchema.Type;
    readonly loaded?: { readonly row: DraftRowInterface; readonly inputs: TeamInputsInterface };
    readonly retryToken?: string | null;
    readonly asNewMessage?: boolean;
}
