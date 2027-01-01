import type { SessionIdType, CommunityIdType, PersonIdType } from '@rondo/contracts';

export interface RosterChangeInterface {
    readonly communityId: CommunityIdType;
    readonly sessionId: SessionIdType;
    readonly actorPersonId: PersonIdType | null;
}
