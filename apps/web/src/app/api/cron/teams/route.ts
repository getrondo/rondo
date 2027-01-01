import { runTeamsTick } from '@rondo/bot';

import { cronRoute } from '../../../../server/cron-route.ts';

export const maxDuration = 60;

export const GET = cronRoute('teams', runTeamsTick);
