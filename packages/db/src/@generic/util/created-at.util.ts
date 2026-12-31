import { instant } from './instant.util.ts';

export const createdAt = () => instant('created_at').notNull().defaultNow();
