import type { GameViewInterface } from '../interface/game-view.interface.ts';

export const winnerOf = ({ official, record }: Pick<GameViewInterface, 'official' | 'record'>): number | null => official ?? record.winner;
