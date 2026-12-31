import { GamePostKindEnum } from '../enum/game-post-kind.enum.ts';

import { play } from './play.constant.ts';

export const gamePostKind = play.enum('game_post_kind', GamePostKindEnum);
