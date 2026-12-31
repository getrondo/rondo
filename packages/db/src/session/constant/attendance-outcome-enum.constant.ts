import { AttendanceOutcomeEnum } from '../enum/attendance-outcome.enum.ts';

import { scheduling } from './scheduling.constant.ts';

export const attendanceOutcomeEnum = scheduling.enum('attendance_outcome', AttendanceOutcomeEnum);
