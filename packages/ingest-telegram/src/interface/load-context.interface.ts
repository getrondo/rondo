import type { ImportPlan } from '../extract/assemble-plan';
import type { Transaction } from './transaction.type';
import type { CommunitySettingsSchema } from '@rondo/contracts';
import type { TelegramSnapshotInterface } from '@rondo/core';

export interface LoadContext {
    readonly transaction: Transaction;
    readonly communityId: string;
    readonly config: typeof CommunitySettingsSchema.fields.ingest.schema.Type;
    readonly plan: ImportPlan;
    readonly snapshot?: TelegramSnapshotInterface | undefined;
    readonly allowRemoval?: boolean | undefined;
}

export interface ReferenceIds {
    readonly activityIdBySport: ReadonlyMap<string, string>;
    readonly venueIdByKey: ReadonlyMap<string, string | undefined>;
    readonly colorIdByEmoji: ReadonlyMap<string, string>;
}

export interface SessionLoadResult {
    readonly sessionIds: readonly string[];
    readonly ambiguousDates: readonly string[];
    readonly teams: number;
    readonly entries: number;
    readonly unassignedGuestRequests: number;
}
