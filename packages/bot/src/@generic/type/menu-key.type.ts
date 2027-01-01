import type { catalogue } from '../constant/catalogue.constant.ts';

export type MenuKeyType = keyof (typeof catalogue)['uk'];
