import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';

export type PollGameType = Pick<
    SessionViewInterface,
    'localDate' | 'localTime' | 'venueName' | 'venueShortName' | 'venueStation' | 'fieldsPlanned' | 'capacityMax'
> &
    Partial<Pick<SessionViewInterface, 'venueAddress' | 'venueLat' | 'venueLng' | 'venueMapUrl'>>;
