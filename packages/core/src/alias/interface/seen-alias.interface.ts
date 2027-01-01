import type { AliasKindEnum } from '@rondo/contracts';

export interface SeenAliasInterface {
    readonly alias: string;
    readonly aliasNorm: string;
    readonly kind: AliasKindEnum.NICKNAME | AliasKindEnum.SELF;
    readonly personName: string | null;
    readonly occurrences: number;
    readonly firstSeenAt: Date;
    readonly lastSeenAt: Date;
}
