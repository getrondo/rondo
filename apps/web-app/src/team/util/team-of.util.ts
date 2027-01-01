import type { BoardViewSchema } from '@rondo/contracts';

const ink = '#211625';
const looks: Readonly<Record<string, { readonly background: string; readonly color: string }>> = {
    '🔴': { background: '#c4302b', color: '#fff' },
    '🔵': { background: '#2352c4', color: '#fff' },
    '🟢': { background: '#1c7a45', color: '#fff' },
    '🟡': { background: '#f4c531', color: ink },
    '⚪': { background: '#f7f1e6', color: ink },
    '🟠': { background: '#f0862f', color: ink }
};
const plain = { background: '#57404f', color: '#fff' };

export const teamOf = (board: typeof BoardViewSchema.Type, ordinal: number) => {
    const team = board.teams.find(entry => entry.ordinal === ordinal);

    return { badge: team?.badge ?? '', name: team?.name ?? '', look: looks[team?.badge ?? ''] ?? plain };
};
