import { ref } from './ref.util.ts';

import type { AnyPgColumn, UpdateDeleteAction } from 'drizzle-orm/pg-core';

export const requiredRef = <Column extends AnyPgColumn>(name: string, target: () => Column, onDelete: UpdateDeleteAction = 'cascade') =>
    ref(name, target, onDelete).notNull();
