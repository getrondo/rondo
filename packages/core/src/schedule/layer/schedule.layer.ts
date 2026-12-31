import * as Layer from 'effect/Layer';

import { NoticeService } from '../service/notice.service.ts';
import { ScheduleService } from '../service/schedule.service.ts';
import { SessionDeletionService } from '../service/session-deletion.service.ts';

export const ScheduleLayer = Layer.mergeAll(ScheduleService.layer, SessionDeletionService.layer, NoticeService.layer);
