// Feature N5: Pure Comment Tree Builder for Cascading Reddit-Style Discussion Threads (Zero DB dependencies)

export interface FlatCommentItem {
  id: number;
  postId: number;
  parentCommentId: number | null;
  userId: number;
  body: string;
  authorName: string;
  expert: boolean;
  createdAt: string;
  createdAtMs: number;
  canDelete: boolean;
}

export interface CommentTreeNode extends FlatCommentItem {
  depth: number;
  isIndented: boolean;
  descendantCount: number;
  children: CommentTreeNode[];
}

export type CommentSortMode = 'experts' | 'oldest' | 'newest';

function countDescendants(node: CommentTreeNode): number {
  let total = node.children.length;
  for (const child of node.children) {
    total += countDescendants(child);
  }
  node.descendantCount = total;
  return total;
}

function hasExpertInSubtree(node: CommentTreeNode): boolean {
  if (node.expert) return true;
  return node.children.some((child) => hasExpertInSubtree(child));
}

function assignDepths(node: CommentTreeNode, depth: number, maxDepth: number): void {
  node.depth = Math.min(depth, maxDepth);
  node.isIndented = depth > 0;
  for (const child of node.children) {
    assignDepths(child, depth + 1, maxDepth);
  }
}

export function buildCommentTree(
  flatComments: FlatCommentItem[],
  sort: CommentSortMode = 'experts',
  maxVisualDepth = 5,
): CommentTreeNode[] {
  const nodeMap = new Map<number, CommentTreeNode>();
  const roots: CommentTreeNode[] = [];

  for (const item of flatComments) {
    nodeMap.set(item.id, {
      ...item,
      depth: 0,
      isIndented: false,
      descendantCount: 0,
      children: [],
    });
  }

  for (const item of flatComments) {
    const node = nodeMap.get(item.id)!;
    if (item.parentCommentId && item.parentCommentId !== item.id && nodeMap.has(item.parentCommentId)) {
      nodeMap.get(item.parentCommentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  for (const root of roots) {
    countDescendants(root);
    assignDepths(root, 0, maxVisualDepth);
  }

  if (sort === 'newest') {
    roots.sort((a, b) => b.createdAtMs - a.createdAtMs || b.id - a.id);
  } else if (sort === 'experts') {
    roots.sort((a, b) => {
      const aExp = hasExpertInSubtree(a) ? 1 : 0;
      const bExp = hasExpertInSubtree(b) ? 1 : 0;
      if (aExp !== bExp) return bExp - aExp;
      return a.createdAtMs - b.createdAtMs || a.id - b.id;
    });
  }

  return roots;
}
