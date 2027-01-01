import { type GameCandidateType, predictGames } from '@rondo/core';

import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';

export const candidatesOf = (data: NewGameDataInterface): GameCandidateType[] =>
    predictGames(data.history, data.planned, { today: data.today });
