const http = require('http');
const mongoose = require('mongoose');
const { MongoStore } = require('connect-mongo');

if (process.argv.includes('--memory')) {
  process.env.NODE_ENV = 'test';
  if (!process.env.MONGO_URI) {
    process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/it_helpdesk_bench';
  }
}

const env = require('../src/config/env');
const { connectDB, disconnectDB } = require('../src/config/db');
const Ticket = require('../src/models/Ticket');
const User = require('../src/models/User');
const authService = require('../src/services/authService');
const app = require('../src/app');
const { pickTechnician } = require('../src/services/roundRobin');
const {
  CATEGORIES,
  URGENCY_LEVELS,
  PRIORITY_LEVELS,
  STATUSES,
  STATUS_LIST,
  SESSION,
  HISTORY_TYPES,
  ASSIGNMENT_METHODS,
  TECHNICIANS,
} = require('../src/config/constants');

function parseArg(prefix, fallback) {
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : fallback;
}

/**
 * Generates `count` realistic tickets in batches of 1,000 for load and index testing.
 * @param {number} count
 * @returns {Promise<number>}
 */
async function seedLoadTickets(count = 10000) {
  await Ticket.deleteMany({});
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const batchSize = 1000;
  let inserted = 0;

  for (let start = 1; start <= count; start += batchSize) {
    const end = Math.min(count, start + batchSize - 1);
    const batch = [];

    for (let seq = start; seq <= end; seq += 1) {
      const category = CATEGORIES[seq % CATEGORIES.length];
      const status = STATUS_LIST[seq % STATUS_LIST.length];
      const urgency = URGENCY_LEVELS[seq % URGENCY_LEVELS.length];
      const priority =
        status === STATUSES.NEW && seq % 2 === 0
          ? null
          : PRIORITY_LEVELS[seq % PRIORITY_LEVELS.length];
      const tech = pickTechnician(seq, TECHNICIANS);
      const daysAgo = seq % 30;
      const createdAt = new Date(now - daysAgo * dayMs - (seq % 24) * 3600 * 1000);
      const isResolved = status === STATUSES.RESOLVED;
      const resolvedAt = isResolved ? new Date(createdAt.getTime() + 12 * 3600 * 1000) : null;

      batch.push({
        sequence: seq,
        ticketNumber: Ticket.formatTicketNumber(seq),
        requesterName: `Employee ${(seq % 60) + 1}`,
        category,
        title: `${category} issue #${seq} (${seq % 5 === 0 ? 'VPN' : 'Workstation'})`,
        description: `Automated load-test ticket ${seq}`,
        claimedUrgency: urgency,
        priority,
        status,
        assignee: tech.name,
        resolutionNote: isResolved ? 'Resolved during load seed generation run.' : '',
        resolvedAt,
        reopenCount: status === STATUSES.REOPENED ? 1 : 0,
        comments: [],
        history: [
          {
            type: HISTORY_TYPES.CREATED,
            by: `Employee ${(seq % 60) + 1}`,
            at: createdAt,
            from: null,
            to: STATUSES.NEW,
          },
          {
            type: HISTORY_TYPES.AUTO_ASSIGNED,
            by: 'system',
            at: createdAt,
            from: null,
            to: tech.name,
            method: ASSIGNMENT_METHODS.ROUND_ROBIN,
          },
        ],
        createdAt,
        updatedAt: resolvedAt || createdAt,
      });
    }

    await Ticket.insertMany(batch, { ordered: false, timestamps: false });
    inserted += batch.length;
  }

  return inserted;
}

function requestJson(port, path, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const startNs = process.hrtime.bigint();
    const payload = body ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: reqHeaders,
      },
      (res) => {
        const chunks = [];
        res.on('data', (d) => chunks.push(d));
        res.on('end', () => {
          const ms = Number(process.hrtime.bigint() - startNs) / 1e6;
          if (res.statusCode < 200 || res.statusCode >= 300) {
            reject(new Error(`Unexpected HTTP ${res.statusCode} on ${path}: ${Buffer.concat(chunks).toString('utf8')}`));
            return;
          }
          resolve({
            ms,
            cookies: res.headers['set-cookie'] || [],
            body: chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null,
          });
        });
      }
    );
    req.on('error', reject);
    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

function mergeCookies(existingCookie, setCookieHeaders) {
  const jar = new Map();
  if (existingCookie) {
    for (const part of existingCookie.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k) jar.set(k, rest.join('='));
    }
  }
  for (const raw of setCookieHeaders || []) {
    const pair = raw.split(';')[0];
    const [k, ...rest] = pair.split('=');
    if (k) jar.set(k.trim(), rest.join('='));
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function percentile(sortedValues, p) {
  const idx = Math.ceil((p / 100) * sortedValues.length) - 1;
  return sortedValues[Math.max(0, Math.min(sortedValues.length - 1, idx))];
}

async function runBenchmark(mongoUri = env.MONGO_URI) {
  const sessionStore = MongoStore.create({
    mongoUrl: mongoUri,
    collectionName: SESSION.COLLECTION_NAME,
    ttl: SESSION.TTL_SECONDS,
    stringify: true,
  });
  const benchApp = app.createApp({ sessionStore });
  const server = benchApp.listen(0);
  const { port } = server.address();

  const benchEmail = `bench.manager.${Date.now()}@company.com`;
  let cookieHeader = '';
  let benchmarkUserId = null;

  try {
    const invite = await authService.provisionPrivilegedInvite({
      name: 'Benchmark Manager',
      email: benchEmail,
      isManager: true,
    });

    const csrfRes = await requestJson(port, '/api/auth/csrf');
    cookieHeader = mergeCookies(cookieHeader, csrfRes.cookies);
    const csrfToken = csrfRes.body.csrfToken;

    const actRes = await requestJson(port, '/api/auth/activate', {
      method: 'POST',
      headers: {
        Cookie: cookieHeader,
        'X-CSRF-Token': csrfToken,
      },
      body: {
        token: invite.inviteToken,
        password: 'BenchPassword123!',
        confirmPassword: 'BenchPassword123!',
      },
    });
    cookieHeader = mergeCookies(cookieHeader, actRes.cookies);
    benchmarkUserId = actRes.body && actRes.body.user && actRes.body.user.id;

    const paths = [
      '/api/tickets?page=1&limit=20',
      '/api/tickets?status=In%20Progress&page=1&limit=20',
      `/api/tickets?assignee=${encodeURIComponent(TECHNICIANS[0].name)}&page=1&limit=20`,
      '/api/tickets?q=VPN&page=1&limit=20',
      '/api/tickets?sort=newest&page=20&limit=20',
    ];

    // Warm up connection pool & query plan cache
    await requestJson(port, paths[0], { headers: { Cookie: cookieHeader } });

    const durations = [];
    for (let round = 0; round < 8; round += 1) {
      for (const path of paths) {
        const { ms } = await requestJson(port, path, { headers: { Cookie: cookieHeader } });
        durations.push(ms);
      }
    }

    durations.sort((a, b) => a - b);
    const stats = {
      requests: durations.length,
      minMs: Number(durations[0].toFixed(2)),
      p50Ms: Number(percentile(durations, 50).toFixed(2)),
      p95Ms: Number(percentile(durations, 95).toFixed(2)),
      maxMs: Number(durations[durations.length - 1].toFixed(2)),
    };

    // Verify index usage via explain()
    const statusExplain = await Ticket.find({
      status: STATUSES.IN_PROGRESS,
      assignee: TECHNICIANS[0].name,
    })
      .limit(20)
      .explain('executionStats');

    return {
      stats,
      winningStage:
        statusExplain.queryPlanner &&
        statusExplain.queryPlanner.winningPlan &&
        JSON.stringify(statusExplain.queryPlanner.winningPlan),
    };
  } finally {
    if (benchmarkUserId) {
      await User.deleteOne({ _id: benchmarkUserId }).catch(() => {});
    }
    await new Promise((resolve) => server.close(resolve));
    await sessionStore.close().catch(() => {});
  }
}

async function main() {
  const count = Number(parseArg('--count=', '10000'));
  const useMemory = process.argv.includes('--memory');
  const shouldBenchmark = process.argv.includes('--benchmark');
  let memoryServer = null;
  let activeMongoUri = env.MONGO_URI;

  try {
    if (useMemory) {
      const { MongoMemoryServer } = require('mongodb-memory-server');
      memoryServer = await MongoMemoryServer.create();
      activeMongoUri = memoryServer.getUri();
      await mongoose.connect(activeMongoUri);
    } else {
      await connectDB(activeMongoUri);
    }

    await Promise.all([Ticket.init(), User.init()]);
    const inserted = await seedLoadTickets(count);
    console.log(`[LoadSeed] Inserted ${inserted} tickets.`);

    if (shouldBenchmark) {
      const { stats, winningStage } = await runBenchmark(activeMongoUri);
      console.log('[LoadSeed] GET /api/tickets latency stats (ms):', stats);
      console.log('[LoadSeed] Indexed query plan:', winningStage);
      if (stats.p95Ms >= 300) {
        console.error(`[LoadSeed] FAILED: p95 ${stats.p95Ms}ms >= 300ms`);
        process.exitCode = 1;
      }
    }
  } finally {
    await disconnectDB().catch(() => {});
    if (memoryServer) {
      await memoryServer.stop();
    }
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[LoadSeed] Error:', err);
    process.exit(1);
  });
}

module.exports = {
  seedLoadTickets,
  runBenchmark,
};
