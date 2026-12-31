import { createHash } from 'node:crypto';

// Enough to notice a change, and it keeps no names
export const digestOf = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0, 16);
