import { fontClasses } from '../../../@generic/constant/font-classes.constant.ts';
import { GameBoard } from '../../../board/screen/game-board.screen.tsx';

import type { Viewport } from 'next';

export const metadata = { title: 'Rondo', robots: { index: false } };

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function GamePage() {
    return (
        <div className={fontClasses}>
            <GameBoard />
        </div>
    );
}
