import { Trans, useLingui } from '@lingui/react/macro';
import { isDefined } from '@rnw-community/shared';
import { emptyPhone, recordOf } from '@rondo/board';
import { resolveLocale } from '@rondo/contracts';
import { useLayoutEffect, useRef, useState } from 'react';

import { boardWords } from '../../@generic/util/board-words.util.ts';
import { LiveField } from '../../match/component/live-field.component.tsx';
import { RecordTable } from '../../record/component/record-table.component.tsx';
import styles from '../style/board-demo.module.css';
import { sampleBoard } from '../util/sample-board.util.ts';

export function SampleMatch({ count }: { readonly count: number }) {
    const { i18n } = useLingui();
    const locale = resolveLocale(i18n.locale);
    const words = boardWords(locale);
    const [board] = useState(() => sampleBoard(count, locale));
    const [phone, change] = useState(emptyPhone);
    const latest = recordOf(board, phone.pending).active.get(1)?.goals.at(-1);
    const scorer = board.players.find(player => player.personId === latest?.scorerId)?.name;
    const assistant = board.players.find(player => player.personId === latest?.assistId)?.name;
    const credit = useRef<HTMLOutputElement>(null);
    const entry = phone.pending.at(-1);
    const addedGoal = entry?.body.kind === 'goal' ? entry.id : null;
    useLayoutEffect(() => {
        // Reveal the picker once on tap. Keep keyboard navigation anchored to its focused control
        const output = credit.current;
        if (!isDefined(addedGoal) || !isDefined(output) || document.activeElement?.matches(':focus-visible')) {
            return;
        }
        const picker = output.previousElementSibling?.querySelector('section[aria-label]');
        if (isDefined(picker)) {
            // Keep the credit visible when both fit. On shorter screens the picker takes priority
            output.scrollIntoView({ block: 'nearest' });
            picker.scrollIntoView({ block: 'nearest' });
        }
    }, [addedGoal]);
    return (
        <>
            <div className={styles.field} data-extra={count > 3}>
                <LiveField board={board} phone={phone} field={1} change={change} isOffline={false} words={words} />
            </div>
            <output ref={credit} data-goal={isDefined(latest)} className={styles.credit}>
                {isDefined(scorer) ? <Trans>Гол {scorer}</Trans> : null}
                {isDefined(assistant) ? (
                    <>
                        {' '}
                        · <Trans>Пас {assistant}</Trans>
                    </>
                ) : null}
            </output>
            <RecordTable board={board} pending={phone.pending} words={words} />
        </>
    );
}
