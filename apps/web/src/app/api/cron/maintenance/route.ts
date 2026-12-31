import { runMaintenance } from '@rondo/bot/jobs/maintenance.job';

import { cronRoute } from '../../../../server/cron-route.ts';

export const maxDuration = 60;

export const GET = cronRoute('maintenance', runMaintenance);
