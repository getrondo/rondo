import * as Layer from 'effect/Layer';

import { OperatorFileService } from '../../@generic/service/operator-file.service.ts';
import { ExportService } from '../../export/service/export.service.ts';
import { ImportLayer } from '../../import/layer/import.layer.ts';
import { IngestionService } from '../service/ingestion.service.ts';

export const IngestionLayer = IngestionService.layer.pipe(
    Layer.provide(Layer.mergeAll(ImportLayer, ExportService.layer, OperatorFileService.layer))
);
