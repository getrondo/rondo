import { failureOf } from './failure-of.util.ts';

export const blocked = (error: unknown) => failureOf(error).code === 'lock_timeout';
