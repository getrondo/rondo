import { isDefined } from '@rnw-community/shared';

import { entryIndex } from './entry-index.util.ts';

import type { EvidenceEntryInterface } from '../interface/evidence-entry.interface.ts';
import type { LinkEvidenceInterface } from '../interface/link-evidence.interface.ts';
import type { LineupEntryIdType, PersonIdType } from '@rondo/contracts';

const withPerson = (entry: EvidenceEntryInterface, personId: PersonIdType | undefined): EvidenceEntryInterface =>
    isDefined(personId) ? { ...entry, personId } : entry;

export const withLinks = (
    evidence: LinkEvidenceInterface,
    personIdByEntry: ReadonlyMap<LineupEntryIdType, PersonIdType>
): LinkEvidenceInterface => ({
    ...evidence,
    ...entryIndex(evidence.entries.map(entry => withPerson(entry, personIdByEntry.get(entry.id))))
});
