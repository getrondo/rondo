import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';

interface DestinationChoiceInterface {
    readonly key: string;
    readonly audience: readonly string[];
}

export const destinationChoices = (data: NewGameDataInterface): DestinationChoiceInterface[] => [
    { key: 'me', audience: [data.selfChatId] },
    ...data.chats.map(chat => ({ key: chat.id, audience: [chat.id] })),
    ...(data.chats.length > 1 ? [{ key: 'all', audience: data.chats.map(chat => chat.id) }] : [])
];
