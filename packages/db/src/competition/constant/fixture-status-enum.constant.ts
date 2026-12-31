import { FixtureStatusEnum } from '../enum/fixture-status.enum.ts';

import { league } from './league.constant.ts';

export const fixtureStatusEnum = league.enum('fixture_status', FixtureStatusEnum);
