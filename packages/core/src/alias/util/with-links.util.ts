import { isDefined } from '@rnw-community/shared';

import { entryIndex } from './entry-index.util.ts';

import type { EvidenceEntryInterface } from '../interface/evidence-entry.interface.ts';
import type { LinkEvidenceInterface } from '../interface/link-evidence.interface.ts';

const withPerson = (entry: EvidenceEntryInterface, personId: string | undefined): EvidenceEntryInterface =>
    isDefined(personId) ? { ...entry, personId } : entry;

export const withLinks = (evidence: LinkEvidenceInterface, personIdByEntry: ReadonlyMap<string, string>): LinkEvidenceInterface => ({
    ...evidence,
    ...entryIndex(evidence.entries.map(entry => withPerson(entry, personIdByEntry.get(entry.id))))
});
