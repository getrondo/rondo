import type { VenueChoiceInterface } from './venue-choice.interface.ts';
import type { GroupsFileSchema, LocaleEnum } from '@rondo/contracts';
import type { PastGameInterface, PlannedGameInterface } from '@rondo/core';

type KnownChat = (typeof GroupsFileSchema.Type)['chats'][number];

export interface NewGameDataInterface {
    readonly history: readonly PastGameInterface[];
    readonly planned: readonly PlannedGameInterface[];
    readonly venues: readonly VenueChoiceInterface[];
    readonly locale: LocaleEnum;
    readonly today: string;
    readonly nowTime: string;
    readonly hasGroup: boolean;
    readonly chats: readonly {
        readonly id: string;
        readonly title: string;
        readonly topicId: number | null;
        readonly weekdays: KnownChat['weekdays'];
    }[];
    readonly selfChatId: string;
    readonly lastChatId: string | null;
    readonly typingHint: boolean;
}
