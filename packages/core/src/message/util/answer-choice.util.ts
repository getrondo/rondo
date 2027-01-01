import { VoteChoiceEnum } from '@rondo/contracts';

import { plusAnswer } from '../constant/plus-answer.constant.ts';

const yesAnswer = /^(?:[+➕✔✅]|буду|играем|да$|yes$)/iu;
const refusal = /^(?:[-–➖❌🙅✖🚫⛔]|нет(?!\p{L})|не\s|играть не\s|no$)|\(-\)/iu;
const otherPlan = /только на (?!игр)/iu;
const time = /(?<!\d)\d{1,2}[.: ]\d{2}(?!\d)/u;
const format = /(?<!\d)\d{1,2}\s?[xх×]\s?\d{1,2}(?!\d)/iu;
const participation = /^\P{L}*(?:буду|могу|при[йи]?ду|прихожу|играем|без разницы)(?!\p{L})/iu;

const isSignupPair = (answers: readonly string[]): boolean => {
    const [first = '', second = ''] = answers;

    return yesAnswer.test(first) || refusal.test(second);
};

const readAnswer = (answer: string): VoteChoiceEnum => {
    if (refusal.test(answer)) {
        return VoteChoiceEnum.NO;
    }

    const isYes = plusAnswer.test(answer) || time.test(answer) || format.test(answer) || participation.test(answer);

    return isYes && !otherPlan.test(answer) ? VoteChoiceEnum.YES : VoteChoiceEnum.OTHER;
};

export const answerChoice = (answers: readonly string[], index: number): VoteChoiceEnum => {
    const trimmed = answers.map(answer => answer.trim());

    if (trimmed.length !== 2) {
        return readAnswer(trimmed[index] ?? '');
    }

    if (!isSignupPair(trimmed)) {
        return VoteChoiceEnum.OTHER;
    }

    return index === 0 ? VoteChoiceEnum.YES : VoteChoiceEnum.NO;
};
