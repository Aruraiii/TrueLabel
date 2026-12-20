import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CommunityService, cleanText, cleanTags, isExpert } from './community.service';

describe('N5 & F12 community portal service', () => {
  const member = { id: 1, role: 'consumer' };
  const admin = { id: 2, role: 'admin' };
  const user = { ...member, isVerified: true, name: 'Reader' };
  const adminUser = { ...admin, isVerified: true, name: 'Moderator' };
  let posts: any,
    comments: any,
    reactions: any,
    flags: any,
    users: any,
    products: any,
    evidence: any,
    service: CommunityService;

  const sample = {
    id: 9,
    userId: 1,
    productId: null,
    kind: 'question',
    title: 'Food question',
    body: 'What is this ingredient?',
    tags: 'food',
    photoMime: null,
    author: user,
    product: null,
    createdAt: new Date(),
    visibility: 'visible',
    resolved: false,
  };

  function makeQb(manyAndCount: [any[], number] = [[sample], 1], rawMany: any[] = [], one: any = sample) {
    const qb: any = {
      leftJoin: jest.fn().mockReturnThis(),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      setParameters: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      insert: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({}),
      getManyAndCount: jest.fn().mockResolvedValue(manyAndCount),
      getMany: jest.fn().mockResolvedValue([]),
      getRawMany: jest.fn().mockResolvedValue(rawMany),
      getOne: jest.fn().mockResolvedValue(one),
      subQuery: jest.fn().mockImplementation(() => qb),
      from: jest.fn().mockReturnThis(),
      getQuery: jest.fn().mockReturnValue('(SELECT 1)'),
    };
    return qb;
  }

  beforeEach(() => {
    const postQb = makeQb([[sample], 1], [{ kind: 'question', cnt: '1' }], sample);
    posts = {
      findOne: jest.fn().mockResolvedValue(sample),
      find: jest.fn().mockResolvedValue([sample]),
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => ({ ...x, id: 9 })),
      update: jest.fn().mockResolvedValue({}),
      findAndCount: jest.fn().mockResolvedValue([[sample], 1]),
      createQueryBuilder: jest.fn().mockReturnValue(postQb),
    };

    const commentQb = makeQb([[], 0], [], null);
    comments = {
      findOne: jest.fn().mockResolvedValue(null),
      findOneBy: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => x),
      update: jest.fn().mockResolvedValue({}),
      createQueryBuilder: jest.fn().mockReturnValue(commentQb),
    };

    const reactionQb = makeQb([[], 0], [{ postId: 9, cnt: '2' }], null);
    reactions = {
      countBy: jest.fn().mockResolvedValue(1),
      findOneBy: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      delete: jest.fn().mockResolvedValue({}),
      createQueryBuilder: jest.fn().mockReturnValue(reactionQb),
    };

    const flagQb = makeQb([[], 0], [{ status: 'pending', cnt: '1' }], null);
    flags = {
      findOne: jest.fn().mockResolvedValue({ id: 5, postId: 9, commentKey: 0, userId: 1, reason: 'Spam', status: 'pending' }),
      findAndCount: jest.fn().mockResolvedValue([
        [{ id: 5, postId: 9, commentKey: 0, userId: 1, reason: 'Spam', status: 'pending', createdAt: new Date() }],
        1,
      ]),
      update: jest.fn().mockResolvedValue({}),
      createQueryBuilder: jest.fn().mockReturnValue(flagQb),
    };

    users = {
      findOne: jest.fn().mockResolvedValue(user),
      findOneBy: jest.fn().mockResolvedValue(user),
      find: jest.fn().mockResolvedValue([user]),
    };
    products = {
      findOne: jest.fn().mockResolvedValue({ id: 3, name: 'Oat Milk', brand: 'Pure' }),
      findOneBy: jest.fn().mockResolvedValue({ id: 3 }),
      find: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn().mockReturnValue(
        makeQb(
          [[{ id: 3, name: 'Oat Milk', brand: 'Pure', category: 'Beverages', qualityScore: 82, barcode: '739' }], 1],
          [],
          null,
        ),
      ),
    };
    products.createQueryBuilder().getMany.mockResolvedValue([
      { id: 3, name: 'Oat Milk', brand: 'Pure', category: 'Beverages', qualityScore: 82, barcode: '739' },
    ]);
    evidence = { validatePhoto: jest.fn().mockReturnValue('image/png') };
    service = new CommunityService(posts, comments, reactions, flags, users, products, evidence);
  });

  it('validates text, trims and deduplicates tags', () => {
    expect(cleanText(' hello ', 3, 20)).toBe('hello');
    expect(cleanTags('#food, food, snacks')).toBe('food, snacks');
    expect(() => cleanText('x', 3, 20)).toThrow(BadRequestException);
    expect(() => cleanTags('a,b,c,d,e,f,g,h,i')).toThrow(BadRequestException);
  });

  it('badges only verified inspectors', () => {
    expect(isExpert({ role: 'inspector', isVerified: true })).toBe(true);
    expect(isExpert({ role: 'inspector', isVerified: false })).toBe(false);
    expect(isExpert({ role: 'consumer', isVerified: true })).toBe(false);
  });

  it('creates a linked question and validates optional photo', async () => {
    const photo = {
      buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      size: 8,
      mimetype: 'image/png',
    };
    await service.create(
      member,
      {
        kind: 'question',
        title: 'Food question',
        body: 'What is this ingredient?',
        tags: 'food',
        productId: '3',
      },
      photo,
    );
    expect(posts.save).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 1,
        kind: 'question',
        productId: 3,
        photoMime: 'image/png',
      }),
    );
    expect(evidence.validatePhoto).toHaveBeenCalledWith(photo);
  });

  it('rejects a fabricated catalog link', async () => {
    products.findOne.mockResolvedValue(null);
    await expect(
      service.create(member, {
        kind: 'question',
        title: 'Food question',
        body: 'What is this ingredient?',
        productId: '55',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents a forged session role', async () => {
    await expect(service.create({ id: 1, role: 'inspector' }, { kind: 'question' })).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('returns standardized pagination, search filters, and grouped counts in feed', async () => {
    const result = await service.feed({ type: 'questions', q: 'ingredient', tag: '#food', page: 1, limit: 12 });
    expect(result.filter).toBe('questions');
    expect(result.total).toBe(1);
    expect(result.totalPages).toBe(1);
    expect(result.hasNextPage).toBe(false);
    expect(result.hasPrevPage).toBe(false);
    expect(result.posts[0].reactionCount).toBe(2);
    expect(result.posts[0]).not.toHaveProperty('passwordHash');
    expect(result.counts).toEqual({ all: 1, experiences: 0, questions: 1 });
  });

  it('returns detail with singular like flag and ownership permissions', async () => {
    const result = await service.detail(9, member);
    expect(result.reactionCount).toBe(1);
    expect(result.isSingleLike).toBe(true);
    expect(result.canResolve).toBe(true);
    expect(result.canDeletePost).toBe(true);
  });

  it('adds a consumer reply and rejects a hidden post', async () => {
    await service.addComment(9, member, 'Helpful answer');
    expect(comments.save).toHaveBeenCalledWith(
      expect.objectContaining({ postId: 9, userId: 1, visibility: 'visible' }),
    );
    comments.findOne.mockResolvedValue({ id: 4, postId: 9, visibility: 'visible' });
    await service.addComment(9, member, 'Nested reply', 4);
    expect(comments.save).toHaveBeenCalledWith(
      expect.objectContaining({ postId: 9, parentCommentId: 4, userId: 1 }),
    );
    comments.findOne.mockResolvedValue(null);
    await expect(service.addComment(9, member, 'Bad parent', 999)).rejects.toThrow(
      NotFoundException,
    );

    posts.createQueryBuilder().getOne.mockResolvedValue(null);
    await expect(service.addComment(9, member, 'Hidden post')).rejects.toThrow(NotFoundException);
  });

  it('allows only the question owner to resolve it', async () => {
    await service.resolve(9, member);
    expect(posts.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 9, userId: 1 }),
      { resolved: true },
    );
    posts.createQueryBuilder().getOne.mockResolvedValue({ ...sample, userId: 2 });
    await expect(service.resolve(9, member)).rejects.toThrow(ForbiddenException);
  });

  it('allows the author to hide their own post and reply', async () => {
    await service.deletePost(9, member);
    expect(posts.update).toHaveBeenCalledWith({ id: 9 }, { visibility: 'hidden' });

    comments.findOne.mockResolvedValue({ id: 12, postId: 9, userId: 1, visibility: 'visible' });
    await service.deleteComment(9, 12, member);
    expect(comments.update).toHaveBeenCalledWith({ id: 12, postId: 9 }, { visibility: 'hidden' });

    comments.findOne.mockResolvedValue({ id: 13, postId: 9, userId: 99, visibility: 'visible' });
    await expect(service.deleteComment(9, 13, member)).rejects.toThrow(ForbiddenException);
  });

  it('supports idempotent reaction insertion and removal', async () => {
    await service.react(9, member, 'add');
    expect(reactions.createQueryBuilder().orIgnore).toHaveBeenCalled();
    await service.react(9, member, 'remove');
    expect(reactions.delete).toHaveBeenCalledWith({ postId: 9, userId: 1 });
  });

  it('queues a post flag and rejects a mismatched comment', async () => {
    await service.flag(9, member, 0, 'Misleading post');
    expect(flags.createQueryBuilder().values).toHaveBeenCalledWith(
      expect.objectContaining({ postId: 9, commentKey: 0, userId: 1, status: 'pending' }),
    );
    await expect(service.flag(9, member, 42, 'Wrong comment')).rejects.toThrow(NotFoundException);
  });

  it('hydrates moderation queue for admin and executes hide, restore, and dismiss actions', async () => {
    users.findOne.mockResolvedValue(adminUser);
    flags.manager = { find: jest.fn().mockResolvedValue([]) };
    const queue = await service.moderationQueue(admin, 'pending', 1, 10);
    expect(queue.flags).toHaveLength(1);
    expect(queue.flags[0].postTitle).toBe('Food question');
    expect(queue.total).toBe(1);

    const manager = {
      findOne: jest.fn().mockResolvedValue({ action: 'hide' }),
      findOneBy: jest.fn().mockResolvedValue({ userId: 1 }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      insert: jest.fn(),
    };
    flags.manager = { transaction: fn => fn(manager) };
    for (const action of ['hide','restore','dismiss'] as const) {
      await service.moderateFlag(5, admin, { action, note: 'Checked content' });
    }
    expect(manager.update).toHaveBeenCalledWith(expect.anything(), { id: 9, visibility: 'visible' }, { visibility: 'hidden' });
    expect(manager.update).toHaveBeenCalledWith(expect.anything(), { id: 9, visibility: 'hidden' }, { visibility: 'visible' });
    expect(manager.update).toHaveBeenCalledWith(expect.anything(), { id: 5, status: 'pending' }, { status: 'dismissed' });
    expect(manager.insert).toHaveBeenCalledTimes(5);
    await expect(service.moderateFlag(5, admin, { action: 'hide' })).rejects.toThrow('explain');
  });

  it('searches catalog foods with bounded SQL query and resolves selected product', async () => {
    const found = await service.searchFormProducts('Oat', 10);
    expect(found).toHaveLength(1);
    expect(products.createQueryBuilder).toHaveBeenCalledWith('p');

    const selected = await service.findFormProductById('3');
    expect(selected).toEqual({ id: 3, name: 'Oat Milk', brand: 'Pure' });
    expect(await service.findFormProductById('')).toBeNull();
  });
});
