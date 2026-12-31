const localTimePattern = /(?<!\d)(1\d|2[0-3]|0?9)\s?[.:-]\s?(00|15|30|45)(?!\d)/gu;

export const findLocalTime = (text: string): string | undefined =>
    text
        .matchAll(localTimePattern)
        .toArray()
        .map(match => `${(match[1] ?? '').padStart(2, '0')}:${match[2]}`)
        .at(0);
