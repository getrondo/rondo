import { isDefined } from '@rnw-community/shared';
import { emptyPhone, recordOf } from '@rondo/board';
import { LocaleEnum } from '@rondo/contracts';
import { useState } from 'react';

import { boardWords } from '../../@generic/util/board-words.util.ts';
import { LiveField } from '../../match/component/live-field.component.tsx';
import { RecordTable } from '../../record/component/record-table.component.tsx';
import styles from '../style/board-demo.module.css';
import { sampleBoard } from '../util/sample-board.util.ts';

const words = boardWords(LocaleEnum.UK);
export function SampleMatch({ count }: { readonly count: number }) {
    const [board] = useState(() => sampleBoard(count));
    const [phone, change] = useState(emptyPhone);
    const latest = recordOf(board, phone.pending).active.get(1)?.goals.at(-1);
    const scorer = board.players.find(player => player.personId === latest?.scorerId);
    const assistant = board.players.find(player => player.personId === latest?.assistId);
    return (
        <>
            <div className={styles.field} data-extra={count > 3}>
                <LiveField board={board} phone={phone} field={1} change={change} isOffline={false} words={words} />
            </div>
            <output className={styles.credit}>
                {isDefined(scorer) ? `Гол ${scorer.name}` : ''}
                {isDefined(assistant) ? ` · Пас ${assistant.name}` : ''}
            </output>
            <RecordTable board={board} pending={phone.pending} words={words} />
        </>
    );
}
