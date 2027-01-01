import { EntryResolutionEnum } from '@rondo/db';

import type { EvidenceEntryInterface } from '../interface/evidence-entry.interface.ts';

export const isOpen = ({ resolvedBy }: EvidenceEntryInterface): boolean =>
    resolvedBy !== EntryResolutionEnum.MANUAL && resolvedBy !== EntryResolutionEnum.ALIAS;
