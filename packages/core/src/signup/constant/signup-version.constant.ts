import { signup } from '@rondo/db';
import { sql } from 'drizzle-orm';

export const signupVersion = sql<string>`${signup}.xmin::text`;
