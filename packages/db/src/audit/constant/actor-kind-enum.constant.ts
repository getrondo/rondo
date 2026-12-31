import { ActorKindEnum } from '../enum/actor-kind.enum.ts';

import { audit } from './audit.constant.ts';

export const actorKindEnum = audit.enum('actor_kind', ActorKindEnum);
