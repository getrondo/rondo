import type { ProposalReasonEnum } from '../enum/proposal-reason.enum.ts';
import type { HardRuleType } from '../type/hard-rule.type.ts';
import type { PersonIdType } from '@rondo/contracts';

export interface ProposalInterface {
    readonly teams: readonly (readonly PersonIdType[])[];
    readonly reason: ProposalReasonEnum;
    readonly balance: number;
    readonly moves: number;
    readonly unresolved: readonly HardRuleType[];
}
