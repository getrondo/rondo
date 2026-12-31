import type { AssistantLayer } from '../layer/assistant.layer.ts';
import type * as Layer from 'effect/Layer';

export type AssistantServicesType = Layer.Success<typeof AssistantLayer>;
