export interface TeamsTapInterface {
    readonly sessionId: string;
    readonly version: number;
    readonly page: number;
    readonly op: string;
    readonly args: readonly string[];
}
