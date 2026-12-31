import * as Layer from 'effect/Layer';

import { CommunityRepository } from '../repository/community.repository.ts';
import { HistoryRepository } from '../repository/history.repository.ts';
import { SessionRepository } from '../repository/session.repository.ts';
import { ImportService } from '../service/import.service.ts';
import { LiveChatService } from '../service/live-chat.service.ts';
import { PersonImportService } from '../service/person-import.service.ts';
import { SessionImportService } from '../service/session-import.service.ts';

const sessions = SessionImportService.layer.pipe(Layer.provide(SessionRepository.layer));

export const ImportLayer = ImportService.layer.pipe(
    Layer.provide(Layer.mergeAll(CommunityRepository.layer, PersonImportService.layer, HistoryRepository.layer, sessions)),
    Layer.provide(LiveChatService.layer)
);
