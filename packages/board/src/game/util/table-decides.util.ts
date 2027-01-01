import type { TeamRowInterface } from '../interface/team-row.interface.ts';

export const tableDecides = (rows: readonly TeamRowInterface[]): boolean => rows.length >= 2 && rows.every(row => row.played > 0);
