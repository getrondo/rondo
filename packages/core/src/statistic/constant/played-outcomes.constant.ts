import { AttendanceOutcomeEnum } from '@rondo/db';

export const playedOutcomes = [AttendanceOutcomeEnum.ATTENDED, AttendanceOutcomeEnum.LATE, AttendanceOutcomeEnum.LEFT_EARLY] as const;
