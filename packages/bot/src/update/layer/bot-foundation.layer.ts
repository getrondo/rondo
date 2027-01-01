import * as Layer from 'effect/Layer';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { ApprovalService } from '../../approval/service/approval.service.ts';
import { BoardService } from '../../board/service/board.service.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { GameCreationService } from '../../game/service/game-creation.service.ts';
import { GameListService } from '../../game/service/game-list.service.ts';
import { GroupMenuService } from '../../group/service/group-menu.service.ts';
import { MembershipService } from '../../group/service/membership.service.ts';
import { AdminNoticeService } from '../../notice/service/admin-notice.service.ts';
import { SignupDeliveryService } from '../../notice/service/signup-delivery.service.ts';
import { RecordMenuService } from '../../record/service/record-menu.service.ts';
import { RecordPostService } from '../../record/service/record-post.service.ts';
import { UpdateLeaseService } from '../service/update-lease.service.ts';

const base = Layer.mergeAll(
    PrivateChatService.layer,
    BoardService.layer,
    GameCreationService.layer,
    UpdateLeaseService.layer,
    DialogService.layer
);

const delivery = Layer.mergeAll(GroupMenuService.layer, AdminNoticeService.layer, RecordMenuService.layer).pipe(Layer.provideMerge(base));

export const BotFoundationLayer = Layer.mergeAll(
    SignupDeliveryService.layer,
    ApprovalService.layer,
    GameListService.layer,
    MembershipService.layer,
    RecordPostService.layer
).pipe(Layer.provideMerge(delivery));
