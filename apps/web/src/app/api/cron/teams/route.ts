import { runTeamsTick } from '@rondo/bot/jobs/teams.job';

import { cronRoute } from '../../../../server/cron-route.ts';

export const maxDuration = 60;

export const GET = cronRoute('teams', runTeamsTick);
