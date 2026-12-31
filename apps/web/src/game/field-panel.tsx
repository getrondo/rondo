import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import styles from './board.module.css';
import { teamOf } from './team-look';
import { MatchMark, PairBib, TeamDisc } from './team-mark';

import type { BoardWords } from './board-text';
import type { BoardViewSchema } from '@rondo/contracts';
import type { FieldView } from '@rondo/core/board/phone';
import type { Pair } from '@rondo/core/record/interface/entry-body.interface';
import type { ReactNode } from 'react';

export type Panel =
    | { readonly kind: 'idle'; readonly recorded: { readonly teams: Pair; readonly score: Pair } | null }
    | { readonly kind: 'scorer'; readonly goalId: string; readonly team: number; readonly isEverybody: boolean }
    | { readonly kind: 'assist'; readonly goalId: string; readonly team: number; readonly scorerId: string }
    | { readonly kind: 'leaves' }
    | { readonly kind: 'pairs' };

interface FieldPanelProps {
    readonly panel: Panel;
    readonly board: typeof BoardViewSchema.Type;
    readonly view: FieldView;
    readonly isOffline: boolean;
    readonly isRematch: boolean;
    // The match has no goal yet, so other teams can still take it over
    readonly canChange: boolean;
    readonly words: BoardWords;
    readonly onPanel: (panel: Panel) => void;
    readonly onCredit: (credit: { readonly goalId: string; readonly scorerId: string | null; readonly assistId: string | null }) => void;
    readonly onLeaves: (team: number) => void;
    readonly onPair: (pair: Pair) => void;
}

const idle: Panel = { kind: 'idle', recorded: null };

// Three names in a row leave room for eight letters on a small phone
const hasLongName = (players: (typeof BoardViewSchema.Type)['players']): boolean => players.some(({ name }) => name.length > 8);

const Choices = ({
    title,
    lead,
    isWide = false,
    options,
    onClose,
    closeText,
    back
}: {
    readonly title: string;
    readonly lead?: ReactNode;
    readonly isWide?: boolean;
    readonly options: readonly {
        readonly key: string;
        readonly text: ReactNode;
        readonly isOff?: boolean;
        readonly isChosen?: boolean;
        readonly onChoose: () => void;
    }[];
    readonly onClose: () => void;
    readonly closeText: string;
    readonly back?: { readonly label: string; readonly onBack: () => void };
}) => (
    <section className={styles.sheet} aria-label={title}>
        <div className={styles.question}>
            {isDefined(back) ? (
                <button type="button" className={styles.back} aria-label={back.label} onClick={back.onBack}>
                    ‹
                </button>
            ) : null}
            <h2>
                {lead}
                <span>{title}</span>
            </h2>
            <button type="button" onClick={onClose}>
                {closeText}
            </button>
        </div>
        {/* A new list starts at its top, and the sheet around it stays */}
        <div
            key={options[0]?.key}
            className={styles.choices}
            data-wide={isWide}
            data-rows={Math.min(4, Math.ceil(options.length / (isWide ? 2 : 3)))}
        >
            {options.map(({ key, text, isOff = false, isChosen = false, onChoose }) => (
                <button key={key} type="button" disabled={isOff} data-chosen={isChosen} onClick={onChoose}>
                    {text}
                </button>
            ))}
        </div>
    </section>
);

// Teams of the other pitch cannot play here at the same time
export const freePairs = ({ teams }: typeof BoardViewSchema.Type, busy: readonly number[]): Pair[] => {
    const free = teams.map(({ ordinal }) => ordinal).filter(ordinal => !busy.includes(ordinal));

    return free.flatMap((ordinal, index) => free.slice(index + 1).map((other): Pair => [ordinal, other]));
};

export const FieldPanel = ({
    panel,
    board,
    view,
    isOffline,
    isRematch,
    canChange,
    words,
    onPanel,
    onCredit,
    onLeaves,
    onPair
}: FieldPanelProps) => {
    const close = () => onPanel(idle);

    switch (panel.kind) {
        case 'scorer': {
            const { goalId, team, isEverybody } = panel;
            const own = board.players.filter(player => player.team === team);
            const rest = board.players.filter(player => player.team !== team);
            const isOwn = isNotEmptyArray(own) && !isEverybody;
            const options = (isOwn ? own : rest).map(({ personId, name, team: other }) => ({
                key: personId,
                text:
                    isOwn || !isDefined(other) ? (
                        name
                    ) : (
                        <>
                            <TeamDisc board={board} team={other} /> {name}
                        </>
                    ),
                onChoose: () => {
                    onCredit({ goalId, scorerId: personId, assistId: null });
                    onPanel({ kind: 'assist', goalId, team, scorerId: personId });
                }
            }));
            const others = { key: 'others', text: `${words('everybody')}…`, onChoose: () => onPanel({ ...panel, isEverybody: true }) };

            return (
                <Choices
                    title={words('whoScored')}
                    isWide={!isOwn || hasLongName(own)}
                    lead={<TeamDisc board={board} team={team} />}
                    options={isOwn && isNotEmptyArray(rest) ? [...options, others] : options}
                    {...(isEverybody ? { back: { label: words('cancel'), onBack: () => onPanel({ ...panel, isEverybody: false }) } } : {})}
                    closeText={words('skip')}
                    onClose={close}
                />
            );
        }
        case 'assist': {
            const { goalId, team, scorerId } = panel;

            return (
                <Choices
                    title={words('whoAssisted')}
                    isWide={hasLongName(board.players.filter(player => player.team === team))}
                    back={{
                        label: words('otherScorer'),
                        onBack: () => {
                            // Whoever skips after this must not leave the wrong scorer behind
                            onCredit({ goalId, scorerId: null, assistId: null });
                            onPanel({ kind: 'scorer', goalId, team, isEverybody: false });
                        }
                    }}
                    options={board.players
                        .filter(player => player.team === team)
                        // The scorer keeps the place, so a second tap does not hit somebody else
                        .map(({ personId, name }) => ({
                            key: personId,
                            text: personId === scorerId ? `⚽ ${name}` : name,
                            isOff: personId === scorerId,
                            onChoose: () => {
                                onCredit({ goalId, scorerId, assistId: personId });
                                close();
                            }
                        }))}
                    closeText={words('skip')}
                    onClose={close}
                />
            );
        }
        case 'leaves': {
            return (
                <Choices
                    title={words('drawAsk')}
                    isWide
                    options={view.teams.map(team => ({
                        key: String(team),
                        text: (
                            <>
                                <TeamDisc board={board} team={team} /> {teamOf(board, team).name}
                            </>
                        ),
                        onChoose: () => onLeaves(team)
                    }))}
                    closeText={words('cancel')}
                    onClose={close}
                />
            );
        }
        case 'pairs': {
            return (
                <Choices
                    title={words('whoPlays')}
                    options={freePairs(board, view.busy).map(pair => ({
                        key: pair.join('-'),
                        text: <PairBib board={board} teams={pair} />,
                        isChosen: pair.join('-') === view.teams.join('-'),
                        onChoose: () => onPair(pair)
                    }))}
                    closeText={words('cancel')}
                    onClose={close}
                />
            );
        }
        case 'idle': {
            return (
                <div className={styles.notes}>
                    {isDefined(panel.recorded) ? (
                        <p role="status">
                            {words('recorded')} <MatchMark board={board} {...panel.recorded} />
                        </p>
                    ) : null}
                    {isDefined(panel.recorded) && isOffline ? <p>{words('openLater')}</p> : null}
                    {isRematch ? (
                        <p>
                            {view.busy.map(team => (
                                <TeamDisc key={team} board={board} team={team} isAlone />
                            ))}{' '}
                            {words('busy', { field: view.field === 1 ? 2 : 1 })}
                        </p>
                    ) : null}
                    {canChange ? (
                        <button type="button" onClick={() => onPanel({ kind: 'pairs' })}>
                            {words('change')}
                        </button>
                    ) : null}
                </div>
            );
        }
        default: {
            return panel satisfies never;
        }
    }
};
