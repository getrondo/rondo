import type { RetryTargetType } from '../type/retry-target.type.ts';

export interface CardStateInterface {
    readonly hasPoll: boolean;
    readonly canDelete: boolean;
    readonly privateOnly: boolean;
    readonly signed: number;
    readonly chats: readonly { readonly chatId: bigint; readonly title: string }[];
    readonly closedTo: readonly { readonly chatId: bigint; readonly title: string }[];
    readonly unknownTo: readonly { readonly chatId: bigint; readonly title: string; readonly token: string }[];
    readonly retry: RetryTargetType | null;
    readonly page: number;
    readonly hasTeams: boolean;
}
