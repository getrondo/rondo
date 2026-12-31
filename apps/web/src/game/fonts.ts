import { Bricolage_Grotesque, Onest } from 'next/font/google';

// The wordmark's typeface has no Cyrillic letters, so it draws the numbers only
const numbers = Bricolage_Grotesque({ subsets: ['latin'], variable: '--numbers' });
const text = Onest({ subsets: ['cyrillic', 'latin'], variable: '--text-face' });

export const fontClasses = `${numbers.variable} ${text.variable}`;
