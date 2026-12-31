import { compilePatterns } from './compile-patterns.util.ts';
import { matchesAny } from './matches-any.util.ts';

import type { CommunitySettingsSchema } from '@rondo/contracts';

export const makeVenueMatcher = (config: typeof CommunitySettingsSchema.fields.ingest.schema.Type) => {
    const compiled = config.venues.map(venue => ({ key: venue.key, regexes: compilePatterns(venue.patterns) }));

    return (text: string): string | undefined => compiled.find(candidate => matchesAny(text, candidate.regexes))?.key;
};
