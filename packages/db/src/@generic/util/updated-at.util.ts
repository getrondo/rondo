import { instant } from './instant.util.ts';

export const updatedAt = () =>
    instant('updated_at')
        .notNull()
        .defaultNow()
        .$onUpdateFn(() => new Date());
