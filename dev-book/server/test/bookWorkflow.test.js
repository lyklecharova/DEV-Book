const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');

process.env.JWT_SECRET = 'dev-book-test-only';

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
    const coverUrl = (number) => `https://example.com/covers/${number}.png`;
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
    app.use(verifyToken);
    app.use('/book', require('../controllers/bookController'));
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));

    async function request(path, { user, method, body } = {}) {
        const headers = user ? {
            'X-Authorization': jwt.sign({ userId: user }, process.env.JWT_SECRET, { expiresIn: '1h' }),
        } : {};
        const response = await fetch(`http://127.0.0.1:${server.address().port}/book${path}`, {
            method, headers, body,
        });
        return { status: response.status, data: await response.json() };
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
        assert.equal((await request(approve, { user: admin, method: 'PATCH' })).status, 200);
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

    await t.test('cleans up an uploaded cover if a database write fails', async (subtest) => {
        subtest.mock.method(console, 'error', () => {});
        failWrite = true;
        try {
            assert.equal((await request('/add', { user: author, method: 'POST', body: submission() })).status, 500);
            assert.equal((await request(`/${bookId}`, { user: author, method: 'PUT', body: submission() })).status, 500);
            assert.deepEqual(deletedImages, [coverUrl(2), coverUrl(3)]);
            assert.equal((await request(`/${bookId}`)).data.image, coverUrl(1));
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
        assert.equal(response.data.image, coverUrl(1));
        assert.equal(response.data.url, maxLengthUrl);
        assert.deepEqual((await request('')).data, []);
        assert.equal((await request(`/admin/${bookId}/reject`, { user: admin, method: 'PATCH' })).status, 200);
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
        assert.equal(response.data.image, coverUrl(4));
        assert.equal(deletedImages.at(-1), coverUrl(1));
        assert.equal((await request(`/${bookId}`, { user: author, method: 'DELETE' })).status, 200);
        assert.equal(deletedImages.at(-1), coverUrl(4));
    });
});
