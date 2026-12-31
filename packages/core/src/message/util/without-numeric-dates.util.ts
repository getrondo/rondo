export const withoutNumericDates = (text: string): string => text.replaceAll(/(?<!\d)\d{1,2}\.\d{1,2}(?=\D*\p{L})/gu, '');
