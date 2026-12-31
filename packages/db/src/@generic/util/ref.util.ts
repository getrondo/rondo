import { uuid } from 'drizzle-orm/pg-core';

export const ref = (name: string) => uuid(name);
