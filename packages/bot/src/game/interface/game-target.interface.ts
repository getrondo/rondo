export interface GameTargetInterface {
    readonly me: boolean;
    readonly where: string;
    readonly silent: boolean;
    readonly reached: { readonly sees: string; readonly told: string } | null;
}
