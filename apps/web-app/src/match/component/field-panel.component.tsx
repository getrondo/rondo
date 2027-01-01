import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import styles from '../../@generic/style/board.module.css';
import { MatchMark } from '../../team/component/match-mark.component.tsx';
import { PairBib } from '../../team/component/pair-bib.component.tsx';
import { TeamDisc } from '../../team/component/team-disc.component.tsx';
import { teamOf } from '../../team/util/team-of.util.ts';

import type { BoardWordsType } from '../../@generic/type/board-words.type.ts';
import type { PanelType } from '../type/panel.type.ts';
import type { creditGoal, PairType, FieldViewInterface } from '@rondo/board';
import type { BoardViewSchema } from '@rondo/contracts';
import type { ReactNode } from 'react';

interface FieldPanelProps {
    readonly panel: PanelType;
    readonly board: typeof BoardViewSchema.Type;
    readonly view: FieldViewInterface;
    readonly isOffline: boolean;
    // The match has no goal yet, so other teams can still take it over
    readonly canChange: boolean;
    readonly words: BoardWordsType;
    readonly onPanel: (panel: PanelType) => void;
    readonly onCredit: (credit: Parameters<typeof creditGoal>[2]) => void;
    readonly onLeaves: (team: number) => void;
    readonly onPair: (pair: PairType) => void;
}

const idle: PanelType = { kind: 'idle', recorded: null };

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

const creditChoices = ({
    panel,
    board,
    words,
    onCredit,
    onPanel
}: Pick<FieldPanelProps, 'board' | 'words' | 'onCredit' | 'onPanel'> & {
    readonly panel: Extract<PanelType, { readonly kind: 'scorer' | 'assist' }>;
}) => {
    const { goalId, team, isNewMatch } = panel;
    if (panel.kind === 'scorer') {
        const { isEverybody } = panel;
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
                onPanel({ kind: 'assist', goalId, team, isNewMatch, scorerId: personId });
            }
        }));
        const others = { key: 'others', text: `${words('everybody')}…`, onChoose: () => onPanel({ ...panel, isEverybody: true }) };

        return (
            <Choices
                title={words(isNewMatch ? 'newScorer' : 'whoScored')}
                isWide={!isOwn || hasLongName(own)}
                lead={<TeamDisc board={board} team={team} />}
                options={isOwn && isNotEmptyArray(rest) ? [...options, others] : options}
                {...(isEverybody ? { back: { label: words('cancel'), onBack: () => onPanel({ ...panel, isEverybody: false }) } } : {})}
                closeText={words('skip')}
                onClose={() => onPanel(idle)}
            />
        );
    }

    const { scorerId } = panel;

    return (
        <Choices
            title={words('whoAssisted')}
            isWide={hasLongName(board.players.filter(player => player.team === team))}
            back={{
                label: words('otherScorer'),
                onBack: () => {
                    // Whoever skips after this must not leave the wrong scorer behind
                    onCredit({ goalId, scorerId: null, assistId: null });
                    onPanel({ kind: 'scorer', goalId, team, isNewMatch, isEverybody: false });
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
                        onPanel(idle);
                    }
                }))}
            closeText={words('skip')}
            onClose={() => onPanel(idle)}
        />
    );
};

export const FieldPanel = (props: FieldPanelProps) => {
    const { panel, board, view, isOffline, canChange, words, onPanel, onCredit, onLeaves, onPair } = props;
    const close = () => onPanel(idle);

    switch (panel.kind) {
        case 'scorer':
        case 'assist': {
            return creditChoices({ panel, board, words, onCredit, onPanel });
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
                    options={view.pairs.map(pair => ({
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
                    {isDefined(view.final) ? <p className={styles.hint}>{words('newGoalHint')}</p> : null}
                    {isDefined(panel.recorded) && !isDefined(view.final) ? (
                        <output>
                            {words('recorded')} <MatchMark board={board} {...panel.recorded} />
                        </output>
                    ) : null}
                    {isDefined(panel.recorded) && isOffline ? <p>{words('openLater')}</p> : null}
                    {view.waiting ? (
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
