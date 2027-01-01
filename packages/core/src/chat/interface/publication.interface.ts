import type { GroupTargetInterface } from '../../@generic/interface/group-target.interface.ts';
import type { ApprovalType } from '../type/approval.type.ts';
import type { SessionIdType } from '@rondo/contracts';
import type * as Effect from 'effect/Effect';

export interface PublicationInterface<Failure> {
    readonly sessionId: SessionIdType;
    readonly target: GroupTargetInterface;
    readonly approval: ApprovalType;
    readonly isAgain?: boolean;
    readonly now: Date;
    readonly checkMemory?: Effect.Effect<{ readonly line: string | null; readonly month: string } | null, Failure> | null;
}
