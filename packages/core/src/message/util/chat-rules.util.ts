import { type CommunitySettingsSchema, VenueKindEnum } from '@rondo/contracts';

// What a chat that also has matches means by a post: a weekly game, a match or something to review
import { isDefined } from '@rnw-community/shared';

import { weekdayOf } from '../../@generic/util/weekday-of.util.ts';

import { compilePatterns } from './compile-patterns.util.ts';
import { isPublicHoliday } from './is-public-holiday.util.ts';
import { matchesAny } from './matches-any.util.ts';

import type { PollFactInterface } from '../interface/poll-fact.interface.ts';

type OtherChatConfig = NonNullable<(typeof CommunitySettingsSchema.fields.ingest.schema.Type)['otherChats']>[number];

const weekend = new Set([0, 6]);

export const chatRules = (
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
    { matchPatterns, matchDates = [] }: OtherChatConfig
) => {
    const patterns = compilePatterns(matchPatterns);
    const kindOfVenue = new Map(config.venues.map(({ key, kind }) => [key, kind]));
    const isMatchDay = (localDate: string): boolean =>
        weekend.has(weekdayOf(localDate)) || isPublicHoliday(localDate) || matchDates.includes(localDate);
    const kindOf = ({
        localDate,
        title,
        venueKey
    }: Pick<PollFactInterface, 'localDate' | 'title' | 'venueKey'>): 'regular' | 'match' | 'unclear' => {
        const isTraining = kindOfVenue.get(venueKey ?? '') === VenueKindEnum.TRAINING;

        if (matchesAny(title, patterns) || (isDefined(venueKey) && !isTraining) || matchDates.includes(localDate)) {
            return 'match';
        }

        if (!isMatchDay(localDate)) {
            return 'regular';
        }

        return isTraining ? 'unclear' : 'match';
    };

    return { kindOf };
};
