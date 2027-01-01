export const marked = (label: string, isCurrent: boolean): string => (isCurrent ? `✓ ${label}` : label);
