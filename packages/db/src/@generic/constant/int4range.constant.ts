import { customType } from 'drizzle-orm/pg-core';

export const int4range = customType<{ data: string; driverData: string }>({
    dataType: () => 'int4range'
});
