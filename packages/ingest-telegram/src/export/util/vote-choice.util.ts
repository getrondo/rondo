import { type SnapshotMessageSchema, VoteChoiceEnum } from '@rondo/contracts';
import { answerChoice } from '@rondo/core';

type Answers = NonNullable<(typeof SnapshotMessageSchema.Type)['poll']>['answers'];

export const voteChoice = (answers: Answers, options: readonly string[]): VoteChoiceEnum => {
    const choices = new Set(
        options.map(option =>
            answerChoice(
                answers.map(answer => answer.text),
                answers.findIndex(answer => answer.option === option)
            )
        )
    );

    if (choices.has(VoteChoiceEnum.YES)) {
        return VoteChoiceEnum.YES;
    }

    return choices.has(VoteChoiceEnum.OTHER) ? VoteChoiceEnum.OTHER : VoteChoiceEnum.NO;
};
