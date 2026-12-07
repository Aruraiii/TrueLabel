import { buildCommentTree, FlatCommentItem } from './comment-tree.helper';

describe('buildCommentTree (N5 cascading threads)', () => {
  const mk = (
    id: number,
    parentCommentId: number | null,
    expert = false,
    createdAtMs = id * 1000,
  ): FlatCommentItem => ({
    id,
    postId: 1,
    parentCommentId,
    userId: id,
    body: `Comment ${id}`,
    authorName: `User ${id}`,
    expert,
    createdAt: '07 Dec 2026',
    createdAtMs,
    canDelete: false,
  });

  it('nests replies under parents, computes descendant counts, and caps visual depth', () => {
    const tree = buildCommentTree(
      [mk(1, null), mk(2, 1), mk(3, 2), mk(4, 3), mk(5, 4), mk(6, 5), mk(7, 6)],
      'oldest',
      5,
    );

    expect(tree).toHaveLength(1);
    expect(tree[0].descendantCount).toBe(6);
    expect(tree[0].depth).toBe(0);
    expect(tree[0].children[0].isIndented).toBe(true);
    // Depth capped at maxVisualDepth = 5
    expect(tree[0].children[0].children[0].children[0].children[0].children[0].children[0].depth).toBe(5);
  });

  it('sorts root threads with expert answers first in experts mode', () => {
    const tree = buildCommentTree(
      [mk(1, null, false, 1000), mk(2, null, false, 2000), mk(3, 2, true, 3000)],
      'experts',
    );

    expect(tree.map((n) => n.id)).toEqual([2, 1]);
    expect(tree[0].children[0].expert).toBe(true);
  });

  it('sorts root threads newest first when requested', () => {
    const tree = buildCommentTree([mk(1, null, false, 1000), mk(2, null, false, 5000)], 'newest');
    expect(tree.map((n) => n.id)).toEqual([2, 1]);
  });

  it('promotes orphaned replies whose parent is hidden/missing to root level', () => {
    const tree = buildCommentTree([mk(10, 999, false)], 'oldest');
    expect(tree).toHaveLength(1);
    expect(tree[0].id).toBe(10);
    expect(tree[0].depth).toBe(0);
  });
});
