import { ref } from './ref.util.ts';

import type { AnyPgColumn, UpdateDeleteAction } from 'drizzle-orm/pg-core';

export const requiredRef = (name: string, target: () => AnyPgColumn, onDelete: UpdateDeleteAction = 'cascade') =>
    ref(name).notNull().references(target, { onDelete });
