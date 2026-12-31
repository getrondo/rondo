import type { AffinityInterface } from '../../balance/interface/affinity.interface.ts';
import type { ColouredRowInterface } from '../../balance/interface/coloured-row.interface.ts';
import type { SolverPlayerInterface } from '../../balance/interface/solver-player.interface.ts';
import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';

export type Tier = 'strong' | 'normal' | 'new';

export interface TeamMember {
    readonly personId: string;
    readonly displayName: string;
    readonly isGuest: boolean;
    readonly hostId: string | null;
    readonly isGk: boolean;
    readonly tgUserId: bigint | null;
    readonly username: string | null;
    readonly tier: Tier | null;
}

export interface TeamSettings {
    readonly leadMinutes: number;
    readonly showHandles: boolean;
}

export interface TeamInputs {
    readonly game: SessionViewInterface;
    readonly members: readonly TeamMember[];
    readonly players: readonly SolverPlayerInterface[];
    readonly habits: ReadonlyMap<string, number>;
    readonly recent: ReadonlyMap<string, number>;
    readonly hasLevels: boolean;
    readonly history: readonly ColouredRowInterface[];
    readonly affinities: ReadonlyMap<string, AffinityInterface>;
    readonly settings: TeamSettings;
}
