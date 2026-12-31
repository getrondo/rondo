interface GuestDescription {
    readonly host?: string | undefined;
    readonly count: number;
}

export interface LineupMemberInterface {
    readonly raw: string;
    readonly userId?: number | undefined;
    readonly handle?: string | undefined;
    readonly alias: string;
    readonly aliasNorm: string;
    readonly isGk: boolean;
    readonly isNewcomer: boolean;
    readonly isSelf: boolean;
    readonly guests: number;
    readonly guest?: GuestDescription | undefined;
}
