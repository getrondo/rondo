export interface SeenAliasInterface {
    readonly alias: string;
    readonly aliasNorm: string;
    readonly kind: 'nickname' | 'self';
    readonly personName: string | null;
    readonly occurrences: number;
    readonly firstSeenAt: Date;
    readonly lastSeenAt: Date;
}
