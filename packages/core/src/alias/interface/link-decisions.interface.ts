export interface LinkDecisionsInterface {
    readonly isRejected: (aliasId: string, personId: string, sessionIds: readonly string[]) => boolean;
    readonly hasOtherNickname: (aliasId: string, personId: string) => boolean;
}
