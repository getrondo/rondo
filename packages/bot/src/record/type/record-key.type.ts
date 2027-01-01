import type { words } from '../constant/words.constant.ts';

export type RecordKeyType = keyof (typeof words)['uk'];
