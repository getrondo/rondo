import { fitLabel } from '../../@generic/util/fit-label.util.ts';
import { toShortId } from '../../@generic/util/to-short-id.util.ts';
import { buttonWidth } from '../constant/button-width.constant.ts';

import { marked } from './marked.util.ts';

import type { VenueChoiceInterface } from '../interface/venue-choice.interface.ts';
import type { NewGameButtonType } from '../type/new-game-button.type.ts';
import type { DraftSchema } from '@rondo/contracts';

export const venueButtons = (
    venues: readonly VenueChoiceInterface[],
    draft: typeof DraftSchema.cases.new.Type,
    button: NewGameButtonType
) => venues.map(venue => [button(fitLabel(marked(venue.name, venue.id === draft.venueId), buttonWidth), 'vs', toShortId(venue.id))]);
