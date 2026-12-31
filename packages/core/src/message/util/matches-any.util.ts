export const matchesAny = (text: string, regexes: readonly RegExp[]): boolean => regexes.some(regex => regex.test(text));
