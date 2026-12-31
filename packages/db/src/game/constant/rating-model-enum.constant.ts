import { RatingModelEnum } from '../enum/rating-model.enum.ts';

import { playPrivate } from './play-private.constant.ts';

export const ratingModelEnum = playPrivate.enum('rating_model', RatingModelEnum);
