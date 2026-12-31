import { type VoteChoiceType, answerChoice } from '@rondo/core';

import type { SnapshotMessageSchema } from '@rondo/contracts';

type Answers = NonNullable<(typeof SnapshotMessageSchema.Type)['poll']>['answers'];

export const voteChoice = (answers: Answers, options: readonly string[]): VoteChoiceType => {
    const choices = new Set(
        options.map(option =>
            answerChoice(
                answers.map(answer => answer.text),
                answers.findIndex(answer => answer.option === option)
            )
        )
    );

    if (choices.has('yes')) {
        return 'yes';
    }

    return choices.has('other') ? 'other' : 'no';
};
