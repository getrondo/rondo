import { uuid, type AnyPgColumn, type UpdateDeleteAction } from 'drizzle-orm/pg-core';

import type { GetColumnData } from 'drizzle-orm';

export const ref = <Column extends AnyPgColumn>(name: string, target: () => Column, onDelete: UpdateDeleteAction = 'set null') =>
    uuid(name).$type<GetColumnData<Column, 'raw'>>().references(target, { onDelete });
