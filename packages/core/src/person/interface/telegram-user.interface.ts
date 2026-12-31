export interface TelegramUserInterface {
    readonly id: bigint;
    readonly firstName: string;
    readonly lastName?: string;
    readonly username?: string;
    readonly languageCode?: string;
}
