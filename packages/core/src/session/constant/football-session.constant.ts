import { SportEnum } from '@rondo/contracts';
import { activity, session } from '@rondo/db';
import { and, eq } from 'drizzle-orm';

export const footballSession = and(eq(activity.id, session.activityId), eq(activity.sport, SportEnum.FOOTBALL));
