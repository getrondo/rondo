import { cronRoute } from '../../../../server/handler/cron-route.handler.ts';
import { serve } from '../../../../server/runtime/serve.runtime.ts';

export const maxDuration = 60;

export const GET = serve(cronRoute('maintenance'));
