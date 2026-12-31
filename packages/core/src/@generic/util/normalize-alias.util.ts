export const normalizeAlias = (value: string): string =>
    value
        .toLowerCase()
        .replaceAll('ё', 'е')
        .replaceAll('й', 'и')
        .replaceAll(/[^\p{L}\p{N}+ ]/gu, ' ')
        .replaceAll(/\s+/gu, ' ')
        .trim();
