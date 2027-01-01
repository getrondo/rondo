import type { ImportPlanInterface } from '../../plan/interface/import-plan.interface.ts';
import type { CommunityIdType, CommunitySettingsSchema } from '@rondo/contracts';
import type { TelegramSnapshotInterface } from '@rondo/core';

export interface LoadContextInterface {
    readonly communityId: CommunityIdType;
    readonly config: typeof CommunitySettingsSchema.fields.ingest.schema.Type;
    readonly plan: ImportPlanInterface;
    readonly snapshot?: TelegramSnapshotInterface | undefined;
    readonly allowRemoval?: boolean | undefined;
}
