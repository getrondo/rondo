import type { CommunitySettingsSchema, LocaleEnum } from '@rondo/contracts';
import type * as Option from 'effect/Option';

export interface CommunityProfileInterface {
    readonly id: string;
    readonly slug: string;
    readonly name: string;
    readonly timezone: string;
    readonly locale: `${LocaleEnum}`;
    readonly config: Option.Option<typeof CommunitySettingsSchema.fields.ingest.schema.Type>;
}
