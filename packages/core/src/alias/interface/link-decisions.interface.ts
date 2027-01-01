import type { AliasIdType, SessionIdType, PersonIdType } from '@rondo/contracts';
export interface LinkDecisionsInterface {
    readonly isRejected: (aliasId: AliasIdType, personId: PersonIdType, sessionIds: readonly SessionIdType[]) => boolean;
    readonly hasOtherNickname: (aliasId: AliasIdType, personId: PersonIdType) => boolean;
}
