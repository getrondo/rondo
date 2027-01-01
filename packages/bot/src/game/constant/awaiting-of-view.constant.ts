import { AwaitingEnum, type DraftSchema } from '@rondo/contracts';

export const awaitingOfView: Partial<Record<(typeof DraftSchema.cases.game.Type)['view'], AwaitingEnum>> = {
    time: AwaitingEnum.TIME,
    day: AwaitingEnum.DATE,
    size: AwaitingEnum.SIZE,
    place: AwaitingEnum.VENUE_NAME,
    venue_name: AwaitingEnum.VENUE_NAME
};
