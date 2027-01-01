import type { SessionIdType, ClosesSchema } from '@rondo/contracts';

// Who allowed a write to a group: the approver with a ✅, or a switch of the group
export type ApprovalType =
    | {
          readonly _tag: 'approver';
          readonly tgUserId: bigint;
          readonly expiresAt?: Date;
          readonly closes?: typeof ClosesSchema.Type | undefined;
          readonly isClosure?: boolean | undefined;
      }
    | { readonly _tag: 'mention' }
    // The approver allowed the post of this game once, and it may be edited after that
    | { readonly _tag: 'game_post'; readonly sessionId: SessionIdType };
