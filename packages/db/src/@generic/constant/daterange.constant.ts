import { customType } from 'drizzle-orm/pg-core';

export const daterange = customType<{ data: string; driverData: string }>({
    dataType: () => 'daterange'
});
