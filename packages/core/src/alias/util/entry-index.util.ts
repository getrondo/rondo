import { isDefined } from '@rnw-community/shared';

import type { EvidenceEntryInterface } from '../interface/evidence-entry.interface.ts';
import type { LinkEvidenceInterface } from '../interface/link-evidence.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export const entryIndex = (entries: readonly EvidenceEntryInterface[]): Pick<LinkEvidenceInterface, 'entries' | 'gamesUnderOtherName'> => {
    const byPerson = new Map<PersonIdType, EvidenceEntryInterface[]>();

    for (const entry of entries) {
        if (isDefined(entry.personId)) {
            byPerson.set(entry.personId, [...(byPerson.get(entry.personId) ?? []), entry]);
        }
    }

    return {
        entries,
        gamesUnderOtherName: (personId, aliasId) =>
            new Set((byPerson.get(personId) ?? []).filter(entry => entry.aliasId !== aliasId).map(({ sessionId }) => sessionId))
    };
};
