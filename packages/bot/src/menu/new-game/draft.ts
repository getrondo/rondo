import type { DraftSchema, GroupsFileSchema } from '@rondo/contracts';
import type { PastGameInterface, PlannedGameInterface } from '@rondo/core';

type KnownChat = (typeof GroupsFileSchema.Type)['chats'][number];

export type DraftView = (typeof DraftSchema.cases.new.Type)['view'];

export interface VenueChoice {
    readonly id: string;
    readonly name: string;
    readonly label: string;
    readonly located: boolean;
}

export interface NewGameData {
    readonly history: readonly PastGameInterface[];
    readonly planned: readonly PlannedGameInterface[];
    readonly venues: readonly VenueChoice[];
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

export interface TypedInput {
    readonly text: string | null;
    readonly location: { readonly lat: number; readonly lng: number } | null;
}

export const emptyDraft: typeof DraftSchema.cases.new.Type = {
    flow: 'new',
    view: 'main',
    manual: false,
    page: 0,
    localDate: null,
    localTime: null,
    venueId: null,
    fields: null,
    places: null,
    sized: false,
    note: null,
    sessionId: null,
    summary: null,
    notice: null,
    audience: [],
    custom: false,
    uncertain: false,
    warning: null,
    targets: [],
    restore: null
};
