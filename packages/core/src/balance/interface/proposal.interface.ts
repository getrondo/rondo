import type { HardRuleType } from '../type/hard-rule.type.ts';
import type { ProposalReasonType } from '../type/proposal-reason.type.ts';

export interface ProposalInterface {
    readonly teams: readonly (readonly string[])[];
    readonly reason: ProposalReasonType;
    readonly balance: number;
    readonly moves: number;
    readonly unresolved: readonly HardRuleType[];
}
