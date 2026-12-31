import { makeRecorder } from './make-recorder.util.ts';
import { recordingTest } from './recording-test.util.ts';

export const recordTelegram = recordingTest(() => ({ recorder: makeRecorder() }));
