# N5 — Community portal (Sprint 2)

Confirmed revised assignment: N5 only, in addition to the already merged F11/F13 features.

## Demo
- Visit /community/feed. As a consumer, publish an experience or a question with tags, optional catalog link and optional JPEG/PNG/WebP photo (3 MB).
- Open a discussion, like/unlike, reply, or report the post or a comment.
- As a verified inspector, open /community/expert-queue and answer a question. The expert badge is derived from the persisted inspector role and isVerified field, not user input.
- Return as the question author and mark it resolved. The question leaves the unanswered queue after a verified expert answer or resolution.
- As admin open /community/content-flags to see reports awaiting F12. Full hide/restore/audit and author notifications belong to F12 and are not claimed here.
- N5 records are separate from F11 review ratings and do not affect food score.

## Setup
NestJS/TypeORM/Handlebars. For PostgreSQL with DB_SYNC=false, apply database/migrations/20261207_n5_community.sql to an isolated development database first; coordinate production migration with the team. No live migration was executed. Photos use bounded base64 in PostgreSQL/SQL.js (not F13 private evidence); feed queries do not select photo data. Only visible posts expose photos. Do not enable the demo role switcher in public production.

## Checks
npm ci
npm run build
npm test -- --runInBand --testPathPattern=community.service
npm run test:e2e -- --runInBand n5-community

Use DB_TYPE=sqljs, NODE_ENV=test, no production database credentials for testing.
Tests are authored but execution must be verified. AI assistance: ChatGPT generated the N5 implementation, migration, tests, views and documentation; student must review and be able to explain the code for viva.
