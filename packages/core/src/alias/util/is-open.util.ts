import type { EvidenceEntryInterface } from '../interface/evidence-entry.interface.ts';
export const isOpen = ({ resolvedBy }: EvidenceEntryInterface): boolean => resolvedBy !== 'manual' && resolvedBy !== 'alias';
