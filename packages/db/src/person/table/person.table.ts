import { uuid, text, date, type AnyPgColumn } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { identity } from '../constant/identity.constant.ts';
import { localeEnum } from '../constant/locale-enum.constant.ts';
import { recordSourceEnum } from '../constant/record-source-enum.constant.ts';

import type { PersonIdType } from '@rondo/contracts';

export const person = identity.table('person', {
    id: id().$type<PersonIdType>(),
    displayName: text('display_name').notNull(),
    locale: enumColumn(localeEnum, 'locale').notNull().default('uk'),
    birthDate: date('birth_date', { mode: 'string' }),
    source: enumColumn(recordSourceEnum, 'source').notNull().default('bot'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    anonymizedAt: instant('anonymized_at'),
    mergedIntoPersonId: uuid('merged_into_person_id')
        .$type<PersonIdType>()
        .references((): AnyPgColumn => person.id, { onDelete: 'set null' })
});
