import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Notification } from '../../personal-food/models/notification.entity';
import { CommunityContentFlag, CommunityPost, PostComment } from '../models/community-post.entity';
import { FoodReview } from '../models/food-review.entity';
import { ModerationAction } from '../models/moderation-action.entity';

// F12: Run inside the caller's transaction so decisions, flags and notifications commit together.
export async function decide(manager: EntityManager, adminId: number,
  target: ModerationAction['target'], targetId: number, action: ModerationAction['action'],
  note: string, flag?: CommunityContentFlag) {
  const reason = typeof note === 'string' ? note.trim() : '';
  if (reason.length < 5 || reason.length > 300 || !['hide','restore','dismiss','delete'].includes(action)) {
    throw new BadRequestException('Choose a valid action and explain it in 5–300 characters');
  }
  const entity = target === 'review' ? FoodReview : target === 'comment' ? PostComment : CommunityPost;
  const criteria = target === 'comment' ? { id: targetId, postId: flag.postId } : { id: targetId };
  const item = await manager.findOneBy<FoodReview | CommunityPost | PostComment>(entity, criteria);
  if (!item) throw new NotFoundException('Content no longer available');
  const productId = target === 'review' ? (item as FoodReview).productId : null;
  if (action === 'dismiss') {
    if (!flag) throw new BadRequestException('A flag is required');
    const changed = await manager.update(CommunityContentFlag, { id: flag.id, status: 'pending' }, { status: 'dismissed' });
    if (!changed.affected) throw new ConflictException('Flag already decided');
  } else {
    if (action === 'delete') {
      if (target !== 'review') throw new BadRequestException('Only reviews can be deleted');
      await manager.delete(FoodReview, targetId);
    } else {
      if (action === 'restore' && target !== 'review') {
        const last = await manager.findOne(ModerationAction, {
          where: [{ target, targetId, action: 'hide' }, { target, targetId, action: 'restore' }],
          order: { id: 'DESC' },
        });
        if (last?.action !== 'hide') throw new ConflictException('Cannot republish author-removed content');
      }
      const visibility = action === 'hide' ? 'hidden' : 'visible';
      const changed = await manager.update<FoodReview | CommunityPost | PostComment>(entity,
        { ...criteria, visibility: action === 'hide' ? 'visible' : 'hidden' }, { visibility });
      if (!changed.affected) throw new ConflictException('Visibility already changed');
      const scope = target === 'review' ? { reviewId: targetId } : { postId: flag.postId, commentKey: flag.commentKey };
      await manager.update(CommunityContentFlag, { ...scope, status: 'pending' }, { status: 'resolved' });
    }
    const verb = { hide: 'hidden', restore: 'restored', delete: 'deleted' }[action];
    await manager.insert(Notification, {
      userId: item.userId, productId, type: 'moderation', severity: action === 'restore' ? 'info' : 'warning',
      title: 'Your ' + target + ' was ' + verb,
      message: 'Reason for ' + target + ' #' + targetId + ': ' + reason,
      linkUrl: productId ? '/community/products/' + productId + '/reviews' : '/community/feed',
    });
  }
  await manager.insert(ModerationAction, { adminId, target, targetId, action, reason, flagId: flag?.id ?? null });
  return productId;
}
