'use strict';
const { z } = require('zod');

const Username = z.string().trim().min(3).max(32).regex(/^[a-zA-Z0-9_.-]+$/);
const Password = z.string().min(8).max(200);
const ID = z.string().min(1).max(64);
const Text = (max=2000) => z.string().min(1).max(max);
const Optional = (s) => s.optional().nullable();

const Schemas = {
  signup: z.object({ username: Username, password: Password, email: z.string().email().max(255).optional() }),
  login: z.object({ username: Username, password: Password }),
  refresh: z.object({ refreshToken: z.string().min(10).max(4096) }),
  postCreate: z.object({
    text: z.string().max(8000).optional().default(''),
    media: z.array(z.string().max(2048)).max(10).optional().default([]),
    visibility: z.enum(['public','followers','private']).optional().default('public'),
    communityId: ID.optional(),
    channelId: ID.optional(),
    tags: z.array(z.string().max(40)).max(20).optional().default([]),
    title: z.string().max(200).optional(),
  }),
  commentCreate: z.object({ text: Text(2000), parentId: ID.optional(), media: z.array(z.string().max(2048)).max(4).optional() }),
  reportCreate: z.object({ category: z.string().max(64), targetType: z.enum(['user','post','comment','message','dm','server','community']), targetId: ID, reason: z.string().max(500).optional() }),
  dmCreate: z.object({ text: Text(4000), media: z.array(z.string().max(2048)).max(4).optional() }),
  msgCreate: z.object({ text: Text(4000).optional().default(''), media: z.array(z.string().max(2048)).max(4).optional().default([]) }),
  reactionCreate: z.object({ kind: z.string().max(32) }),
  followAction: z.object({}),
  settingsPatch: z.record(z.any()),
  serverCreate: z.object({ name: z.string().min(2).max(64), description: z.string().max(500).optional() }),
  channelCreate: z.object({ name: z.string().min(1).max(64), kind: z.enum(['text','voice','announce']).optional().default('text') }),
  inviteCreate: z.object({ ttl: z.number().int().min(60).max(60*60*24*30).optional() }),
  appealCreate: z.object({ targetType: z.string().max(32), targetId: ID, reason: Text(2000) }),
  searchQuery: z.object({ q: z.string().min(1).max(120), kind: z.enum(['user','post','tag','community','server','all']).optional().default('all') }),
  modAction: z.object({ name: z.string().max(64), payload: z.record(z.any()).optional() }),
  crisisToggle: z.object({ enabled: z.boolean(), unlockKey: z.string().max(200).optional(), reason: z.string().max(500).optional(), ttlMinutes: z.number().int().min(0).max(60*24*7).optional() }),
};

function validate(schema, body){
  const r = schema.safeParse(body);
  if (!r.success) {
    const issues = r.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
    const err = new Error('validation_failed: ' + issues);
    err.status = 400; err.code = 'VALIDATION';
    throw err;
  }
  return r.data;
}
module.exports = { z, Schemas, validate, Username, Password, ID };
