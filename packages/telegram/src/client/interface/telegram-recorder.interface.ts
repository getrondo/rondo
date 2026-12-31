interface RecordedCall {
    readonly method: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly result?: unknown;
}

export interface TelegramRecorderInterface {
    readonly calls: RecordedCall[];
    readonly failures: Map<string, Error>;
    readonly reply: (method: string, payload: Readonly<Record<string, unknown>>) => unknown;
}
