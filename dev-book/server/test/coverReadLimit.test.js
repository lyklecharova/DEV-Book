const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createCoverReadLimit } = require('../middleware/coverReadLimit');

test('bounds cover throughput, sources and concurrent reads independently', () => {
    let now = 0;
    const acquire = createCoverReadLimit({ clock: () => now, maxRequests: 3, maxActive: 2, maxSources: 2 });
    const response = {
        set(name, value) { this[name] = value; },
        status(code) { this.statusCode = code; return this; },
        json() {},
    };
    const request = (ip) => acquire({ ip, headers: { 'x-forwarded-for': 'untrusted' } }, response);
    const releaseA = request('source-a');
    const releaseB = request('source-a');
    assert.equal(request('source-a'), null);
    assert.equal(response.statusCode, 503);
    releaseA();
    assert.equal(request('source-a'), null);
    assert.equal(response.statusCode, 429);
    assert.equal(response['Retry-After'], '60');
    const releaseC = request('source-b');
    assert.equal(request('source-c'), null);
    assert.equal(response.statusCode, 429);
    releaseB();
    releaseC();
    now = 60_000;
    assert.equal(typeof request('source-c'), 'function');
});
