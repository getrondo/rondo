import type { DecisionOutcomeType } from './decision-outcome.type.ts';

export type ApprovalRequestType = Extract<DecisionOutcomeType, { _tag: 'awaiting' }>['request'];
