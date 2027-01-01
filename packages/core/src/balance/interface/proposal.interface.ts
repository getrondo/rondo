import type { HardRuleType } from '../type/hard-rule.type.ts';
import type { ProposalReasonType } from '../type/proposal-reason.type.ts';
import type { PersonIdType } from '@rondo/contracts';

export interface ProposalInterface {
    readonly teams: readonly (readonly PersonIdType[])[];
    readonly reason: ProposalReasonType;
    readonly balance: number;
    readonly moves: number;
    readonly unresolved: readonly HardRuleType[];
}
