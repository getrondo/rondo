import type { ApprovalRowSchema } from '@rondo/contracts';

export interface ApprovalRowInterface extends Omit<typeof ApprovalRowSchema.Type, 'raw'> {
    readonly nickname: string;
    readonly aliasNorm: string;
}
