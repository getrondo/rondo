import { MockLanguageModelV4 } from 'ai/test';

export const silentModel = new MockLanguageModelV4({ doGenerate: async () => await Promise.reject(new Error('gateway down')) });
