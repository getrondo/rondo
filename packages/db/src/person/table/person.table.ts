import { type PersonIdType, RecordSourceEnum } from '@rondo/contracts';
import { uuid, text, date, boolean, type AnyPgColumn } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { identity } from '../constant/identity.constant.ts';
import { localeEnum } from '../constant/locale-enum.constant.ts';
import { recordSourceEnum } from '../constant/record-source-enum.constant.ts';
import { StoredLocaleEnum } from '../enum/stored-locale.enum.ts';

export const person = identity.table('person', {
    id: id().$type<PersonIdType>(),
    displayName: text('display_name').notNull(),
    locale: localeEnum('locale').notNull().default(StoredLocaleEnum.UK),
    preferredLocale: localeEnum('preferred_locale'),
    allowMemories: boolean('allow_memories').notNull().default(true),
    birthDate: date('birth_date', { mode: 'string' }),
    source: recordSourceEnum('source').notNull().default(RecordSourceEnum.BOT),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    anonymizedAt: instant('anonymized_at'),
    mergedIntoPersonId: uuid('merged_into_person_id')
        .$type<PersonIdType>()
        .references((): AnyPgColumn => person.id, { onDelete: 'set null' })
});
