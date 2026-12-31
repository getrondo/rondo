import type { DatabaseType } from '@rondo/db';

export type Transaction = Parameters<Parameters<DatabaseType['transaction']>[0]>[0];
