import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CommunityService, cleanText, cleanTags, isExpert } from './community.service';

describe('N5 community portal', () => {
  const member = { id: 1, role: 'consumer' };
  const user = { ...member, isVerified: true, name: 'Reader' };
  let posts: any, comments: any, reactions: any, flags: any, users: any, products: any, evidence: any, service: CommunityService;
  const sample = { id: 9, userId: 1, kind: 'question', title: 'Food question', body: 'What is this ingredient?', tags: 'food', author: user, createdAt: new Date(), visibility: 'visible', resolved: false };
  beforeEach(() => {
    posts = { findOne: jest.fn().mockResolvedValue(sample), create: jest.fn(x => x), save: jest.fn(async x => ({...x,id:9})), update: jest.fn().mockResolvedValue({}), findAndCount: jest.fn().mockResolvedValue([[sample],1]) };
    comments = { findOneBy: jest.fn().mockResolvedValue(null), find: jest.fn().mockResolvedValue([]), create: jest.fn(x=>x), save: jest.fn(async x=>x) };
    const insert = { insert: jest.fn().mockReturnThis(), values: jest.fn().mockReturnThis(), orIgnore: jest.fn().mockReturnThis(), execute: jest.fn().mockResolvedValue({}) };
    reactions = { countBy: jest.fn().mockResolvedValue(0), findOneBy: jest.fn().mockResolvedValue(null), delete: jest.fn().mockResolvedValue({}), createQueryBuilder: jest.fn().mockReturnValue(insert) };
    flags = { createQueryBuilder: jest.fn().mockReturnValue(insert) };
    users = { findOneBy: jest.fn().mockResolvedValue(user) };
    products = { findOneBy: jest.fn().mockResolvedValue({id:3}) };
    evidence = { validatePhoto: jest.fn().mockReturnValue('image/png') };
    service = new CommunityService(posts,comments,reactions,flags,users,products,evidence);
  });
  it('validates text, trims and deduplicates tags', () => {
    expect(cleanText(' hello ',3,20)).toBe('hello');
    expect(cleanTags('#food, food, snacks')).toBe('food, snacks');
    expect(()=>cleanText('x',3,20)).toThrow(BadRequestException);
  });
  it('badges only verified inspectors', () => {
    expect(isExpert({role:'inspector',isVerified:true})).toBe(true);
    expect(isExpert({role:'inspector',isVerified:false})).toBe(false);
    expect(isExpert({role:'consumer',isVerified:true})).toBe(false);
  });
  it('creates a linked question and validates optional photo', async () => {
    const photo = {buffer:Buffer.from([137,80,78,71,13,10,26,10]),size:8,mimetype:'image/png'};
    await service.create(member,{kind:'question',title:'Food question',body:'What is this ingredient?',tags:'food',productId:'3'},photo);
    expect(posts.save).toHaveBeenCalledWith(expect.objectContaining({userId:1,kind:'question',productId:3,photoMime:'image/png'}));
    expect(evidence.validatePhoto).toHaveBeenCalledWith(photo);
  });
  it('rejects a fabricated catalog link', async () => {
    products.findOneBy.mockResolvedValue(null);
    await expect(service.create(member,{kind:'question',title:'Food question',body:'What is this ingredient?',productId:'55'})).rejects.toThrow(BadRequestException);
  });
  it('prevents a forged session role', async () => {
    await expect(service.create({id:1,role:'inspector'},{kind:'question'})).rejects.toThrow(ForbiddenException);
  });
  it('filters the feed to visible questions', async () => {
    const result = await service.feed('questions',1);
    expect(posts.findAndCount).toHaveBeenCalledWith(expect.objectContaining({where:{visibility:'visible',kind:'question'}}));
    expect(result.posts[0]).not.toHaveProperty('passwordHash');
  });
  it('adds a consumer reply and rejects a hidden post', async () => {
    await service.addComment(9,member,'Helpful answer');
    expect(comments.save).toHaveBeenCalledWith(expect.objectContaining({postId:9,userId:1,visibility:'visible'}));
    posts.findOne.mockResolvedValue(null);
    await expect(service.addComment(9,member,'Hidden post')).rejects.toThrow(NotFoundException);
  });
  it('allows only the question owner to resolve it', async () => {
    await service.resolve(9,member);
    expect(posts.update).toHaveBeenCalledWith(expect.objectContaining({id:9,userId:1}),{resolved:true});
    posts.findOne.mockResolvedValue({...sample,userId:2});
    await expect(service.resolve(9,member)).rejects.toThrow(ForbiddenException);
  });
  it('supports idempotent reaction insertion and removal', async () => {
    await service.react(9,member,'add');
    expect(reactions.createQueryBuilder().orIgnore).toHaveBeenCalled();
    await service.react(9,member,'remove');
    expect(reactions.delete).toHaveBeenCalledWith({postId:9,userId:1});
  });
  it('queues a post flag and rejects a mismatched comment', async () => {
    await service.flag(9,member,0,'Misleading post');
    expect(flags.createQueryBuilder().values).toHaveBeenCalledWith(expect.objectContaining({postId:9,commentKey:0,userId:1,status:'pending'}));
    await expect(service.flag(9,member,42,'Wrong comment')).rejects.toThrow(NotFoundException);
  });
});
