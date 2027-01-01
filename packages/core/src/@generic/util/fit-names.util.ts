import { isNotEmptyArray } from '@rnw-community/shared';

// Count the visible names before escaping them or adding Telegram links
export const fitNames = <Entry extends { readonly displayName: string }>(
    entries: readonly Entry[],
    budget: number,
    render: (entry: Entry) => string
): string[] => {
    const kept: string[] = [];
    let left = budget;
    for (const entry of entries) {
        const remaining = entries.length - kept.length;
        const length = entry.displayName.length + (isNotEmptyArray(kept) ? 2 : 0);
        const reserve = remaining > 1 ? `, +${remaining - 1}`.length : 0;
        if (length + reserve > left) {
            return [...kept, `+${remaining}`];
        }
        kept.push(render(entry));
        left -= length;
    }
    return kept;
};
