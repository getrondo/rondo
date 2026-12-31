import type { PgEnumObject } from 'drizzle-orm/pg-core';

// Until every caller uses enum members, accept the corresponding stored string literals too
export const enumColumn = <Values extends Record<string, string>>(column: PgEnumObject<Values>, name: string) =>
    column(name).$type<`${Values[keyof Values]}`>();
