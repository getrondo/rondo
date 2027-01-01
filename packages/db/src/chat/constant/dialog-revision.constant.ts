import { comms } from './comms.constant.ts';

export const dialogRevision = comms.sequence('dialog_revision', { startWith: 1_000_000_000, maxValue: 2_147_483_647 });
