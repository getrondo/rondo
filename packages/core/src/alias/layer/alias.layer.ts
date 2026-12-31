import * as Layer from 'effect/Layer';

import { AliasLinkService } from '../service/alias-link.service.ts';
import { AliasService } from '../service/alias.service.ts';
import { LinkEvidenceService } from '../service/link-evidence.service.ts';
import { VoteLinkService } from '../service/vote-link.service.ts';

export const AliasLayer = Layer.mergeAll(AliasLinkService.layer, VoteLinkService.layer).pipe(
    Layer.provideMerge(Layer.merge(AliasService.layer, LinkEvidenceService.layer))
);
