const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const { mongo } = require('mongoose');
const { PassThrough, Readable } = require('node:stream');

process.env.JWT_SECRET = 'dev-book-test-only';
process.env.GCS_BUCKET = 'fixture-covers';

const Book = require('../models/Books');
const User = require('../models/User');
const storage = require('../services/storage');
const verifyToken = require('../middleware/authMidleware');

const author = '000000000000000000000001';
const admin = '000000000000000000000002';
const visitor = '000000000000000000000003';
const bookId = '000000000000000000000010';
const resourceUrl = 'https://example.com/engineering';
const maxLengthUrl = 'https://example.com/'.padEnd(2048, 'a');
const invalidResourceUrls = [
    'http://example.com', 'javascript:void(0)', 'data:text/plain,hello',
    'file:///book', '/relative', '//example.com/path', 'not-a-url',
    'https:example.com', 'https:///example.com', 'https://', 'https://[invalid',
    'https://reader@example.com', 'https://:secret@example.com', maxLengthUrl + 'a',
];

test('book submission, ownership and moderation over HTTP', async (t) => {
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#0f766e' } }).png().toBuffer();
    let book;
    let failWrite = false;
    let uploads = 0;
    const deletedImages = [];
    let readError;
    let injectedStream;
    let sharedImage;
    const readCover = t.mock.method(storage, 'openBookCover', () => ({
        type: 'image/png',
        stream: injectedStream ?? Readable.from((async function* () {
            if (readError) throw readError;
            yield png.subarray(0, 16);
            yield png.subarray(16);
        })()),
    }));
    const coverUrl = (number) => `https://storage.googleapis.com/fixture-covers/${number * 114}-abc.png`;
    const matches = (filter) => book && Object.entries(filter).every(
        ([key, value]) => book[key] === value,
    );
    function project(document, fields) {
        if (!fields) return { ...document };
        return Object.fromEntries(
            ['_id', ...fields.split(' ')].map((key) => [key, document[key]]),
        );
    }
    t.mock.method(User, 'findById', async (id) => ({
        email: `${id}@example.com`,
        role: id === admin ? 'admin' : 'user',
    }));
    const createBook = t.mock.method(Book, 'create', async (record) => {
        if (failWrite) throw new Error('Database write failed');
        book = { _id: bookId, ...record };
        return book;
    });
    t.mock.method(Book, 'find', (filter, fields) => {
        const results = matches(filter) ? [project(book, fields)] : [];
        return Object.assign(Promise.resolve(results), { sort: async () => results });
    });
    t.mock.method(Book, 'findOne', async (filter, fields) => (
        matches(filter) ? project(book, fields) : null
    ));
    t.mock.method(Book, 'findById', async (id) => (
        book?._id === id ? { ...book } : null
    ));
    t.mock.method(Book, 'exists', async ({ image }) => (
        book?.image === image || sharedImage === image ? { _id: bookId } : null
    ));
    const updateBook = t.mock.method(Book, 'findOneAndUpdate', async (filter, update) => {
        if (!matches(filter)) return null;
        if (failWrite) throw new Error('Database write failed');
        Object.assign(book, update.$set);
        return book;
    });
    t.mock.method(Book, 'findOneAndDelete', async (filter) => {
        if (!matches(filter)) return null;
        const deleted = book;
        book = undefined;
        return deleted;
    });
    t.mock.method(storage, 'uploadBookImage', async () => coverUrl(++uploads));
    t.mock.method(storage, 'deleteBookImage', async (image) => {
        if (image) deletedImages.push(image);
    });

    const app = express();
    app.locals.CatalogBook = Book;
    app.use(verifyToken);
    app.use('/book', require('../controllers/bookController'));
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));

    async function request(path, { user, method, body, signal } = {}) {
        const headers = user ? {
            'X-Authorization': jwt.sign({ userId: user }, process.env.JWT_SECRET, { expiresIn: '1h' }),
        } : {};
        const response = await fetch(`http://127.0.0.1:${server.address().port}/book${path}`, {
            method, headers, body, signal,
        });
        const type = response.headers.get('content-type');
        const data = type?.startsWith('image/') ? Buffer.from(await response.arrayBuffer()) : await response.json();
        return { status: response.status, data, headers: response.headers };
    }

    function submission({ url = resourceUrl, cover = true, bytes = png } = {}) {
        const fields = new FormData();
        fields.set('title', 'Designing useful systems');
        fields.set('url', url);
        fields.set('additionalInfo', 'A guide to designing reliable software.');
        if (cover) fields.set(
            'image',
            new Blob([bytes], { type: 'image/png' }),
            'cover.png',
        );
        return fields;
    }

    await t.test('catalog maps only database availability failures to 503', async (subtest) => {
        const logs = [];
        subtest.mock.method(console, 'error', (line) => logs.push(JSON.parse(line)));
        let failure;
        subtest.mock.method(Book, 'find', async () => { throw failure; });
        for (const [error, status] of [
            [new mongo.MongoNetworkError('fixture'), 503],
            [Object.defineProperty(new mongo.MongoDriverError('fixture'), 'name', { value: 'MongoWaitQueueTimeoutError' }), 503],
            [Object.assign(new Error('fixture'), { name: 'MongoWaitQueueTimeoutError' }), 500],
            [new mongo.MongoServerSelectionError('fixture', {}), 503],
            [new mongo.MongoServerError({ code: 50, errmsg: 'fixture' }), 503],
            [new mongo.MongoServerError({ code: 10107, errmsg: 'fixture' }), 503],
            [new mongo.MongoServerError({ code: 13, errmsg: 'fixture' }), 500],
            [Object.assign(new TypeError('fixture'), { code: 50 }), 500],
        ]) {
            failure = error;
            const response = await request('');
            assert.equal(response.status, status);
            assert.deepEqual(response.data, { error: 'Failed to load books' });
            assert.deepEqual(logs.pop(), { event: 'catalog_read_failed', status });
        }
    });

    await t.test('catalog waits for a failed getMore and cleanup, never returning the first batch alone', async (subtest) => {
        subtest.mock.method(console, 'error', () => {});
        const batches = [[{ _id: bookId, title: 'First' }], [{ _id: author, title: 'Second' }]];
        let fail = true;
        let closed = 0;
        const getMore = subtest.mock.fn(async () => {
            if (fail) throw new mongo.MongoNetworkTimeoutError('fixture');
            return batches[1];
        });
        const find = subtest.mock.fn(async (filter, fields, options) => {
            assert.deepEqual(filter, { status: 'approved' });
            assert.equal(fields, 'title image url additionalInfo ownerId');
            assert.equal(options.maxTimeMS, 1500);
            try {
                return batches[0].concat(await getMore());
            } finally {
                await new Promise((resolve) => setImmediate(resolve));
                closed++;
            }
        });
        app.locals.CatalogBook = { find };
        subtest.after(() => { app.locals.CatalogBook = Book; });
        const response = await request('', { signal: AbortSignal.timeout(5000) });
        assert.equal(response.status, 503);
        assert.deepEqual(response.data, { error: 'Failed to load books' });
        assert.equal(closed, 1);
        assert.equal(find.mock.callCount(), 1);
        fail = false;
        const recovered = await request('');
        assert.equal(recovered.status, 200);
        assert.deepEqual(recovered.data, batches.flat());
        assert.equal(getMore.mock.callCount(), 2);
        assert.equal(closed, 2);
    });

    await t.test('validates a submission before uploading the image', async () => {
        for (const url of invalidResourceUrls) {
            const response = await request('/add', {
                user: author, method: 'POST', body: submission({ url }),
            });
            assert.equal(response.status, 400, url);
        }
        assert.equal(uploads, 0);
        assert.equal(createBook.mock.callCount(), 0);
    });

    await t.test('creates a private pending book and permits its owner to view it', async () => {
        const response = await request('/add', { user: author, method: 'POST', body: submission() });
        assert.equal(response.status, 201);
        assert.equal(response.data.status, 'pending');
        assert.deepEqual((await request('')).data, []);
        assert.equal((await request(`/${bookId}`)).status, 404);
        assert.equal((await request('/mine')).status, 401);
        assert.equal((await request('/mine', { user: author })).data[0].status, 'pending');
        assert.equal((await request(`/mine/${bookId}`, { user: author })).status, 200);
        assert.deepEqual((await request('/mine', { user: visitor })).data, []);
        assert.equal((await request(`/mine/${bookId}`, { user: visitor })).status, 404);
    });

    await t.test('publishes only after admin approval and keeps submitter email private', async () => {
        const approve = `/admin/${bookId}/approve`;
        assert.equal((await request(approve, { user: author, method: 'PATCH' })).status, 403);
        assert.equal((await request('/admin/pending', { user: admin })).data[0].submittedByEmail, `${author}@example.com`);
        const approved = await request(approve, { user: admin, method: 'PATCH' });
        assert.equal(approved.status, 200);
        assert.equal(approved.data.book.image, null);
        const { data: [entry] } = await request('');
        assert.equal(entry._id, bookId);
        assert.equal(entry.submittedByEmail, undefined);
        assert.equal((await request(`/${bookId}`)).data.submittedByEmail, undefined);
    });

    await t.test('checks ownership before processing multipart and rejects corrupt covers', async () => {
        const route = `/${bookId}`;
        assert.equal((await request(route, { user: visitor, method: 'PUT', body: submission({ bytes: png.subarray(0, 15) }) })).status, 403);
        assert.equal((await request(route, { user: visitor, method: 'DELETE' })).status, 403);
        assert.equal((await request(route, { user: author, method: 'PUT', body: submission({ bytes: png.subarray(0, 15) }) })).status, 400);
        const excessiveFields = submission();
        excessiveFields.append('unexpected', 'sample');
        assert.equal((await request(route, { user: author, method: 'PUT', body: excessiveFields })).status, 400);
        assert.equal((await request(route, { user: author, method: 'PUT', body: submission({ bytes: Buffer.alloc(2 * 1024 * 1024 + 1) }) })).status, 413);
        assert.equal(uploads, 1);
    });

    await t.test('cover read failure logs the same 503 returned over HTTP', async (subtest) => {
        const logs = [];
        subtest.mock.method(console, 'error', (line) => logs.push(JSON.parse(line)));
        readError = new Error('fixture storage detail');
        try {
            const response = await request(`/${bookId}/cover`);
            assert.equal(response.status, 503);
            assert.deepEqual(logs, [{ event: 'cover_read_failed', status: response.status }]);
        } finally {
            readError = undefined;
        }
    });

    await t.test('streams only managed covers within moderation access rules', async (subtest) => {
        subtest.mock.method(console, 'error', () => {});
        const original = { ...book };
        const route = `/${bookId}/cover`;
        const managed = 'https://storage.googleapis.com/fixture-covers/123-abc.png';
        try {
            book.image = managed;
            const publicBook = (await request(`/${bookId}`)).data;
            assert.equal(publicBook.managedCover, true);
            assert.equal(publicBook.image, null);
            const cover = await request(route);
            assert.equal(cover.status, 200);
            assert.equal(cover.headers.get('cache-control'), 'no-store');
            assert.equal(cover.headers.get('content-type'), 'image/png');
            assert.deepEqual(cover.data, png);
            assert.equal(readCover.mock.calls.at(-1).arguments[0], '123-abc.png');

            const partialEdit = new FormData();
            partialEdit.set('title', 'Return to review');
            assert.equal((await request(`/${bookId}`, { user: author, method: 'PUT', body: partialEdit })).status, 200);
            assert.equal(book.status, 'pending');
            for (const status of ['pending', 'rejected']) {
                book.status = status;
                const calls = readCover.mock.callCount();
                assert.equal((await request(route)).status, 404);
                assert.equal((await request(route, { user: visitor })).status, 404);
                assert.equal(readCover.mock.callCount(), calls);
                assert.equal((await request(route, { user: author })).status, 200);
                assert.equal((await request(route, { user: admin })).status, 200);
            }
            book.status = 'approved';
            const calls = readCover.mock.callCount();
            assert.equal((await request('/invalid/cover')).status, 400);
            for (const image of [null, 'https://example.test/cover.png', 'https://storage.googleapis.com/other/123-abc.png',
                'https://storage.googleapis.com/fixture-covers/folder/123-abc.png']) {
                book.image = image;
                assert.equal((await request(route)).status, 404);
            }
            assert.equal(readCover.mock.callCount(), calls);

            book.image = managed;
            readError = Object.assign(new Error('fixture storage detail'), { code: 404 });
            assert.equal((await request(route)).status, 404);
            readError.code = 403;
            const failure = await request(route);
            assert.equal(failure.status, 503);
            assert.deepEqual(failure.data, { error: 'Cover temporarily unavailable' });
        } finally {
            readError = undefined;
            book = original;
        }
    });

    await t.test('cleans up an uploaded cover if a database write fails', async (subtest) => {
        subtest.mock.method(console, 'error', () => {});
        failWrite = true;
        try {
            assert.equal((await request('/add', { user: author, method: 'POST', body: submission() })).status, 500);
            assert.equal((await request(`/${bookId}`, { user: author, method: 'PUT', body: submission() })).status, 500);
            assert.deepEqual(deletedImages, [coverUrl(2), coverUrl(3)]);
            assert.equal((await request(`/${bookId}`)).data.managedCover, true);
            assert.equal(book.image, coverUrl(1));
        } finally {
            failWrite = false;
        }
    });

    await t.test('returns edits for review, preserves an existing cover and supports rejection', async () => {
        const response = await request(`/${bookId}`, {
            user: author, method: 'PUT', body: submission({ cover: false, url: maxLengthUrl }),
        });
        assert.equal(response.status, 200);
        assert.equal(response.data.status, 'pending');
        assert.equal(response.data.managedCover, true);
        assert.equal(book.image, coverUrl(1));
        assert.equal(response.data.url, maxLengthUrl);
        assert.deepEqual((await request('')).data, []);
        const rejected = await request(`/admin/${bookId}/reject`, { user: admin, method: 'PATCH' });
        assert.equal(rejected.status, 200);
        assert.equal(rejected.data.book.image, null);
        assert.equal((await request('/mine', { user: author })).data[0].status, 'rejected');
    });

    await t.test('rejects invalid edit URLs before writes and permits partial legacy edits', async () => {
        book.url = 'http://example.com/legacy';
        const original = { ...book };
        const uploadCount = uploads;
        const writeCount = updateBook.mock.callCount();
        for (const url of invalidResourceUrls) {
            const response = await request(`/${bookId}`, {
                user: author, method: 'PUT', body: submission({ url }),
            });
            assert.equal(response.status, 400, url);
        }
        assert.equal(uploads, uploadCount);
        assert.equal(updateBook.mock.callCount(), writeCount);
        assert.deepEqual(book, original);

        const partialEdit = new FormData();
        partialEdit.set('title', 'Updated title');
        const response = await request(`/${bookId}`, {
            user: author, method: 'PUT', body: partialEdit,
        });
        assert.equal(response.status, 200);
        assert.equal(response.data.title, 'Updated title');
        assert.equal(response.data.url, original.url);
    });

    await t.test('replaces a cover on resubmission and removes it when the book is deleted', async () => {
        const response = await request(`/${bookId}`, {
            user: author, method: 'PUT', body: submission(),
        });
        assert.equal(response.status, 200);
        assert.equal(response.data.status, 'pending');
        assert.equal(response.data.image, null);
        assert.equal(response.data.managedCover, true);
        assert.equal(book.image, coverUrl(4));
        assert.equal((await request(`/${bookId}/cover`, { user: author })).status, 200);
        assert.equal(readCover.mock.calls.at(-1).arguments[0], '456-abc.png');
        assert.equal(deletedImages.at(-1), coverUrl(1));
        assert.equal((await request(`/${bookId}`, { user: author, method: 'DELETE' })).status, 200);
        assert.equal(deletedImages.at(-1), coverUrl(4));
        assert.equal((await request(`/${bookId}/cover`, { user: author })).status, 404);
    });

    await t.test('preserves an object referenced by another book', async () => {
        book = { _id: bookId, ownerId: author, image: coverUrl(4), status: 'pending' };
        sharedImage = book.image;
        const before = deletedImages.length;
        try {
            assert.equal((await request(`/${bookId}`, { user: author, method: 'DELETE' })).status, 200);
            assert.equal(deletedImages.length, before);
        } finally {
            sharedImage = undefined;
        }
    });

    await t.test('keeps production cover uploads closed until explicitly enabled', async () => {
        const previous = process.env.NODE_ENV;
        const previousGate = process.env.GCS_COVER_WRITES_ENABLED;
        const before = uploads;
        process.env.NODE_ENV = 'production';
        delete process.env.GCS_COVER_WRITES_ENABLED;
        try {
            assert.equal((await request('/add', { user: author, method: 'POST', body: submission() })).status, 503);
            assert.equal(uploads, before);
        } finally {
            if (previous === undefined) delete process.env.NODE_ENV;
            else process.env.NODE_ENV = previous;
            if (previousGate === undefined) delete process.env.GCS_COVER_WRITES_ENABLED;
            else process.env.GCS_COVER_WRITES_ENABLED = previousGate;
        }
    });

    await t.test('closes GCS streams after a mid-transfer failure or a client disconnect', async (subtest) => {
        const logs = [];
        subtest.mock.method(console, 'error', (line) => logs.push(JSON.parse(line)));
        book = { _id: bookId, ownerId: author, status: 'approved', image: coverUrl(4) };
        for (const upstreamFailure of [true, false]) {
            const stream = new PassThrough();
            injectedStream = stream;
            const closed = new Promise((resolve) => stream.once('close', resolve));
            const controller = new AbortController();
            stream.write(png.subarray(0, 16));
            try {
                const response = await fetch(`http://127.0.0.1:${server.address().port}/book/${bookId}/cover`, {
                    signal: controller.signal,
                });
                assert.equal(response.status, 200);
                const reader = response.body.getReader();
                assert.equal((await reader.read()).value.length, 16);
                if (upstreamFailure) {
                    stream.destroy(new Error('fixture upstream error'));
                    await assert.rejects(reader.read());
                } else {
                    controller.abort();
                }
                await closed;
                assert.equal(stream.destroyed, true);
                await new Promise((resolve) => setImmediate(resolve));
            } finally {
                controller.abort();
                stream.destroy();
                injectedStream = undefined;
            }
        }
        assert.deepEqual(logs.map(({ event }) => event), ['cover_stream_failed', 'cover_client_disconnected']);
        assert.ok(logs.every((row) => !JSON.stringify(row).includes('fixture upstream')));
    });
});
