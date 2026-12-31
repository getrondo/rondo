import * as Layer from 'effect/Layer';

import { GameRecordService } from '../service/game-record.service.ts';
import { ResultService } from '../service/result.service.ts';

export const RecordLayer = GameRecordService.layer.pipe(Layer.provideMerge(ResultService.layer));
