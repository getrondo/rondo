import { SessionReviewEnum } from '../enum/session-review.enum.ts';

import { scheduling } from './scheduling.constant.ts';

export const sessionReviewEnum = scheduling.enum('session_review', SessionReviewEnum);
