import type { catalogue } from '../constant/catalogue.constant.ts';

export type MessageKeyType = keyof (typeof catalogue)['uk'];
