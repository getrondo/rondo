export const pairKey = (first: string, second: string): string => (first < second ? `${first}|${second}` : `${second}|${first}`);
