const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const sharp = require('sharp');
process.env.JWT_SECRET = 'local-test-signing-material-only';

const { createApp } = require('../app');
const { createRateLimit, mongoCounter } = require('../middleware/rateLimit');
const { validateEnvironment } = require('../constants/constants');
const { validateCover } = require('../services/coverValidation');
const { logStartupFailure } = require('../services/logger');
const User = require('../models/User');
const Book = require('../models/Books');

const id = '000000000000000000000001';
const origin = 'https://frontend.example.com';
const config = { secret: process.env.JWT_SECRET, production: true, origins: [origin], trustedProxies: [] };

test('HTTP security and legacy credentials with fake storage', async (t) => {
    let queries = 0;
    let unavailable = false;
    const storedPassword = 'Example1!' + 'x'.repeat(75);
    const password = await bcrypt.hash(storedPassword, 4);
    t.mock.method(User, 'findOne', async () => { queries++; return { _id: id, role: 'user', password }; });
    t.mock.method(console, 'error', () => {});
    const counts = new Map();
    const app = createApp({
        config,
        consume: async (key) => {
            if (unavailable) throw Error('Synthetic counter failure');
            const next = (counts.get(key) || 0) + 1;
            counts.set(key, next);
            return next;
        },
        isReady: async () => { if (unavailable) throw Error('Synthetic DB failure'); },
    });
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const request = (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
    const submit = (path, data) => request(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });

    const preflight = await request('/book/mine', {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'X-Authorization' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
    assert.match(preflight.headers.get('access-control-allow-headers'), /X-Authorization/i);

    const blocked = await request('/health', { headers: { Origin: 'https://other.example.com' } });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.headers.get('access-control-allow-origin'), null);

    const health = await request('/health');
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-powered-by'), null);
    assert.equal((await request('/ready')).status, 200);

    const expired = jwt.sign({ userId: id }, config.secret, { expiresIn: -10 });
    const malformed = jwt.sign({ userId: 'invalid-id' }, config.secret, { expiresIn: '1h' });
    const wrongAlgorithm = jwt.sign({ userId: id }, config.secret, { expiresIn: '1h', algorithm: 'HS384' });
    for (const token of [expired, malformed, wrongAlgorithm, 'invalid-token']) {
        assert.equal((await request('/book/mine', { headers: { 'X-Authorization': token } })).status, 401);
    }

    assert.equal((await submit('/user/login', { email: { invalid: true }, password: 'Example1!' })).status, 400);
    assert.equal((await submit('/user/login', { email: 'reader@example.com', password: [] })).status, 400);
    assert.equal(queries, 0);
    assert.equal((await submit('/user/register', { email: 'reader@example.com', password: storedPassword })).status, 400);
    assert.equal((await submit('/user/register', { email: 'reader@example.com', password: 'Example1!' + String.fromCodePoint(0x44f).repeat(32) })).status, 400);

    const legacy = await submit('/user/login', { email: 'Reader@example.com', password: storedPassword });
    assert.equal(legacy.status, 200);
    assert.equal(jwt.verify((await legacy.json()).token, config.secret).userId, id);

    let response;
    for (let attempt = 0; attempt < 8; attempt++) {
        response = await submit('/user/login', { email: 'Reader@example.com', password: 'Incorrect1!' });
    }
    assert.equal(response.status, 429);
    assert.ok(Number(response.headers.get('retry-after')) > 0);
    assert.equal((await submit('/user/login', { email: 'other@example.com', password: storedPassword })).status, 200);

    unavailable = true;
    assert.equal((await submit('/user/login', { email: 'reader@example.com', password: storedPassword })).status, 503);
    assert.equal((await request('/ready')).status, 503);
    assert.equal((await request('/health')).status, 200);
});

test('limiter windows recover and a different source is independent', async () => {
    let now = 1000;
    const counts = new Map();
    const limit = createRateLimit(async (key) => {
        const next = (counts.get(key) || 0) + 1;
        counts.set(key, next);
        return next;
    }, config.secret, () => now)('loginPair');
    async function hit(ip) {
        let status = 200;
        const response = { set() {}, status(code) { status = code; return this; }, json() {} };
        await limit({ ip, body: { email: 'reader@example.com' } }, response, () => {});
        return status;
    }
    for (let i = 0; i < 8; i++) assert.equal(await hit('192.0.2.1'), 200);
    assert.equal(await hit('192.0.2.1'), 429);
    assert.equal(await hit('192.0.2.2'), 200);
    now = 901000;
    assert.equal(await hit('192.0.2.1'), 200);
});

test('Mongo counter uses atomic increment and handles concurrent first insert', async () => {
    let calls = 0;
    const store = mongoCounter({
        async findOneAndUpdate(filter, update, options) {
            calls++;
            assert.deepEqual(filter, { _id: 'test-key' });
            assert.equal(update.$inc.count, 1);
            assert.equal(options.maxTimeMS, 750);
            assert.equal(options.returnDocument, 'after');
            if (calls === 1) throw Object.assign(Error(), { code: 11000 });
            assert.equal(options.upsert, false);
            return { count: 2 };
        },
    });
    assert.equal(await store('test-key', new Date(0)), 2);
});

test('Mongoose casts book ownership and serializes managed cover references', () => {
    const query = Book.findOne({ _id: id, ownerId: id }, 'image status ownerId');
    const filter = query.cast(Book);
    assert.equal(filter._id.toHexString(), id);
    assert.equal(filter.ownerId.toHexString(), id);
    assert.deepEqual(query.projection(), { image: 1, status: 1, ownerId: 1 });
    const image = 'https://storage.googleapis.com/fixture-covers/123-abc.png';
    const book = Book.hydrate({ _id: id, ownerId: id, image, status: 'pending' });
    assert.equal(book.toObject().image, image);
    assert.equal(book.toObject().ownerId.toHexString(), id);
    assert.deepEqual(Book.exists({ image }).getFilter(), { image });
});

test('bounds outstanding counter operations and releases capacity without retrying ambiguous writes', async () => {
    let active = 0;
    let calls = 0;
    let release;
    const blocked = new Promise((resolve) => { release = resolve; });
    const counter = mongoCounter({
        async findOneAndUpdate() {
            calls++;
            active++;
            try {
                await blocked;
                throw new Error('Synthetic socket timeout');
            } finally {
                active--;
            }
        },
    });
    const requests = Promise.allSettled(Array.from({ length: 16 }, () => counter('fixture', new Date())));
    assert.equal(active, 16);
    try {
        await assert.rejects(counter('fixture', new Date()), /busy/);
        assert.equal(calls, 16);
    } finally {
        release();
        await requests;
    }
    assert.equal(active, 0);
    assert.equal(calls, 16);
    await assert.rejects(counter('fixture', new Date()), /socket timeout/);
    assert.equal(calls, 17);
});

test('returns 503 after a slow mock database operation settles or is aborted', async (t) => {
    t.mock.method(console, 'error', () => {});
    let activeProbe = 0;
    let activeCounter = 0;
    let counterCalls = 0;
    let probeStarted;
    const started = new Promise((resolve) => { probeStarted = resolve; });
    const app = createApp({
        config,
        consume: mongoCounter({
            async findOneAndUpdate() {
                counterCalls++;
                activeCounter++;
                try {
                    await delay(80);
                    throw new Error('Synthetic database timeout');
                } finally {
                    activeCounter--;
                }
            },
        }),
        async isReady(signal) {
            activeProbe++;
            probeStarted();
            try {
                await delay(10_000, undefined, { signal });
            } finally {
                activeProbe--;
            }
        },
    });
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const request = (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
    const start = performance.now();
    const readiness = request('/ready');
    await started;
    assert.equal((await request('/ready')).status, 503);
    assert.equal(activeProbe, 1);
    const counterStart = performance.now();
    assert.equal((await request('/user/login', { method: 'POST' })).status, 503);
    const counterMs = performance.now() - counterStart;
    assert.equal(activeCounter, 0);
    assert.equal(counterCalls, 1);
    assert.equal((await readiness).status, 503);
    const readinessMs = performance.now() - start;
    assert.equal(activeProbe, 0);
    assert.ok(counterMs >= 60 && counterMs < 2500);
    assert.ok(readinessMs >= 1100 && readinessMs < 4000);
    t.diagnostic(`Mock HTTP 503: rate limiter ${Math.round(counterMs)} ms, readiness ${Math.round(readinessMs)} ms`);
});

test('full decode accepts only intact JPEG, PNG or WebP within the limits', async () => {
    const image = sharp({ create: { width: 32, height: 32, channels: 3, background: '#15803d' } });
    for (const format of ['jpeg', 'png', 'webp']) {
        const data = await image.clone().toFormat(format).toBuffer();
        assert.equal(await validateCover({ buffer: data, mimetype: `image/${format}` }), null);
        assert.equal(await validateCover({ buffer: data.subarray(0, data.length - 16), mimetype: `image/${format}` }), 400);
        assert.equal(await validateCover({ buffer: data, mimetype: 'text/plain' }), 400);
    }
    const tooWide = await sharp({ create: { width: 4097, height: 1, channels: 3, background: '#15803d' } }).png().toBuffer();
    assert.equal(await validateCover({ buffer: tooWide, mimetype: 'image/png' }), 400);
    assert.equal(await validateCover({ buffer: Buffer.alloc(2 * 1024 * 1024 + 1), mimetype: 'image/png' }), 413);
});

test('environment validation and startup logging omit sensitive values', (t) => {
    const rows = [];
    t.mock.method(console, 'error', (row) => rows.push(JSON.parse(row)));
    const env = { JWT_SECRET: config.secret, MONGO_DB_CONNECTION_STRING: 'mongodb://localhost/example' };
    const local = validateEnvironment(env);
    assert.ok(local.origins.includes('http://localhost:5173'));
    assert.deepEqual(local.trustedProxies, []);
    assert.throws(() => validateEnvironment({ ...env, NODE_ENV: 'production' }), { code: 'INVALID_ENV' });
    assert.throws(() => validateEnvironment({ ...env, TRUSTED_PROXY_CIDRS: '0.0.0.0/0' }), /TRUSTED_PROXY_CIDRS/);
    const error = Object.assign(Error('fake confidential value'), { code: 'ECONNREFUSED' });
    logStartupFailure('mongodb_connect', error);
    assert.deepEqual(rows[0], { event: 'startup_failed', stage: 'mongodb_connect', reason: 'ECONNREFUSED', status: 500 });
});
