import type { EntryBodySchema } from '../entry-body.model';

export type Pair = readonly [number, number];

export type Field = 1 | 2;

export type EntryBody = typeof EntryBodySchema.Type;

export interface Entry {
    readonly id: string;
    readonly by: string;
    // An admin's word counts at once. It is stored, so a role given or taken later changes no earlier evening
    readonly isAdmin: boolean;
    readonly body: EntryBody;
}
