import { isDefined } from '@rnw-community/shared';

const beeps = [0, 0.35, 0.7];
let audio: AudioContext | null = null;

// A phone plays sound later only when a tap prepared it
export const prepareSignal = () => {
    audio ??= new AudioContext();
    void audio.resume();
};

export const playSignal = () => {
    if (!isDefined(audio)) {
        return;
    }

    for (const delay of beeps) {
        const tone = audio.createOscillator();
        tone.frequency.value = 1760;
        tone.connect(audio.destination);
        tone.start(audio.currentTime + delay);
        tone.stop(audio.currentTime + delay + 0.2);
    }
};
