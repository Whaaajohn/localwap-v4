## had to break down server.js file  down 

## Layout

```
server-modular/
├── server.js              # bootstrap: app, middleware order, mount, sockets, boot
├── core/
│   ├── config.js          # env validation + CFG constants
│   ├── deps.js            # Store, Audit, EventBus, CrisisMode, XPEngine singletons
│   ├── helpers.js         # uid, sha256, now, lower, pubUser, getUserByName, etc.
│   ├── limiters.js        # rate limit cache (normal/crisis) + limiter(name)
│   └── middleware.js      # attachActor, authRequired, adminOnly, modOrAdmin,
│                          # botScope, adminBotKeyRequired, multer + persistUpload
├── routes/                # one router per concern; mounted in same order as original
│   ├── meta.js                /, /api/health, /api/version
│   ├── auth.js                /api/auth/{signup,login,refresh,logout,me}
│   ├── users.js               /api/users/*
│   ├── follows.js             /api/users/*/follow + follow-requests/*
│   ├── blocks.js              block/unblock/mute/unmute
│   ├── settings.js            /api/settings
│   ├── media.js               /api/media/upload
│   ├── posts.js               /api/posts/* + reactions
│   ├── comments.js            /api/posts/:id/comments + replies/like/report
│   ├── search.js              /api/search + history + saved
│   ├── hashtags.js            follow/unfollow/trending
│   ├── feed.js                /api/feed{,/explore,/hashtag/:tag}
│   ├── communities.js         /api/communities/*
│   ├── servers.js             servers + channels + invites + webhooks + mods
│   ├── messages.js            /api/channels/:id/messages + pin
│   ├── dms.js                 /api/dms/*
│   ├── moderation.js          reports, queue, log, appeals
│   ├── crisis.js              /api/crisis/{status,enable,disable,broadcast}
│   ├── admin.js               /api/admin/* + admin actions registry + rollback
│   ├── bots.js                bot create/list/regenerate, /api/bot/* + flag
│   ├── xp.js                  XP, leaderboards, karma, title
│   └── notifications.js       /api/notifications/*
└── sockets/
    └── index.js           # io setup, auth/crisis use, room joins, event bus bridge
```