const express = require('express');
const multer = require('multer');
const { pipeline } = require('node:stream/promises');
const { isValidObjectId, mongo } = require('mongoose');
const router = express.Router();
const { isLogUser, isAdmin } = require('../middleware/guards');

const Book = require('../models/Books');
const User = require('../models/User');
const { uploadBookImage, deleteBookImage, managedCoverName, openBookCover, ALLOWED_TYPES, MAX_BYTES } = require('../services/storage');
const { validateCover } = require('../services/coverValidation');
const { logFailure } = require('../services/logger');
const { createCoverReadLimit } = require('../middleware/coverReadLimit');

const publicBookFields = 'title image url additionalInfo ownerId';
const acquireCoverRead = createCoverReadLimit();

async function cleanupBookCover(image, req) {
    if (!managedCoverName(image)) return;
    try {
        if (!await Book.exists({ image })) await deleteBookImage(image);
    } catch {
        logFailure('cover_cleanup_failed', req);
    }
}

function presentBook(book) {
    if (!managedCoverName(book.image)) return book;
    const data = book.toObject ? book.toObject() : book;
    return { ...data, image: null, managedCover: true };
}

router.get('/:id/cover', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const release = acquireCoverRead(req, res);
    if (!release) return;
    const missing = () => res.status(404).json({ error: 'Cover not found' });
    let stream;
    let timeout;
    let sourceFailed = false;
    const disconnect = () => {
        if (!res.writableFinished && !sourceFailed) logFailure('cover_client_disconnected', req, 499);
        stream?.destroy();
    };
    res.once('close', disconnect);
    try {
        const book = await Book.findById(req.params.id, 'image status ownerId');
        if (!book) return missing();
        if (book.status !== 'approved') {
            if (!req.userId) return missing();
            if (String(book.ownerId) !== req.userId &&
                (await User.findById(req.userId, 'role'))?.role !== 'admin') return missing();
        }
        const name = managedCoverName(book.image);
        if (!name) return missing();
        if (res.destroyed) return;
        const cover = openBookCover(name);
        stream = cover.stream;
        stream.once('error', () => { sourceFailed = true; });
        timeout = setTimeout(() => stream.destroy(new Error('Cover read timed out')), 15_000);
        const chunks = stream[Symbol.asyncIterator]();
        const first = await chunks.next();
        if (first.done) return missing();
        res.set('Content-Type', cover.type);
        await pipeline((async function* () {
            yield first.value;
            yield* chunks;
        })(), res);
    } catch (error) {
        if (res.destroyed || res.headersSent) {
            if (sourceFailed) logFailure('cover_stream_failed', req, 503);
            if (!res.destroyed) res.destroy();
            return;
        }
        if (Number(error.code) === 404) return missing();
        logFailure('cover_read_failed', req, 503);
        res.status(503).json({ error: 'Cover temporarily unavailable' });
    } finally {
        res.removeListener('close', disconnect);
        clearTimeout(timeout);
        stream?.destroy();
        release();
    }
});

function isHttpsResourceUrl(value) {
    if (typeof value !== 'string') return false;
    const input = value.trim();
    if (!/^https:\/\/[^/\\\s]/i.test(input)) return false;
    try {
        const url = new URL(input);
        return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
    } catch {
        return false;
    }
}

function bookFieldError({ title, url, additionalInfo } = {}, partial = false) {
    if ((!partial || title !== undefined) && (typeof title !== 'string' || !title.trim())) {
        return 'Book title is required';
    }
    if (typeof url === 'string' && url.trim().length > 2048) return 'Resource URL must be at most 2048 characters';
    if ((!partial || url !== undefined) && !isHttpsResourceUrl(url)) {
        return 'Enter a valid HTTPS resource URL without a username or password';
    }
    if ((!partial || additionalInfo !== undefined) && (typeof additionalInfo !== 'string' || !additionalInfo.trim())) {
        return 'A description is required';
    }
    if (title?.trim().length > 300) return 'Title must be at most 300 characters';
    if (additionalInfo?.trim().length > 12000) return 'Description must be at most 12000 characters';
}

router.param('id', (req, res, next, id) => {
    if (!isValidObjectId(id)) {
        return res.status(400).json({ error: 'Invalid book ID' });
    }
    next();
});

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BYTES, files: 1, fields: 3, parts: 5, fieldSize: 48000, fieldNameSize: 32 },
    fileFilter: (req, file, cb) => {
        if (ALLOWED_TYPES.has(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Image must be a JPEG, PNG, or WebP under 2 MB'));
        }
    },
});

function handleUpload(req, res, next) {
    upload.single('image')(req, res, async (err) => {
        try {
            if (err) {
                const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
                return res.status(status).json({ error: 'Provide one JPEG, PNG or WebP cover up to 2 MiB and valid book fields.' });
            }
            if (Object.keys(req.body || {}).some((key) => !['title', 'url', 'additionalInfo'].includes(key))) {
                return res.status(400).json({ error: 'Unexpected book field' });
            }
            if (req.file) {
                if (process.env.NODE_ENV === 'production' && process.env.GCS_COVER_WRITES_ENABLED !== 'true') {
                    return res.status(503).json({ error: 'Cover uploads are temporarily disabled.' });
                }
                const status = await validateCover(req.file);
                if (status === 503) {
                    res.set('Retry-After', '2');
                    return res.status(503).json({ error: 'Image processing is busy. Try again shortly.' });
                }
                if (status) return res.status(status).json({ error: 'Use a valid JPEG, PNG or WebP cover up to 2 MiB, 4096 px per side and 8 megapixels.' });
            }
            return next();
        } catch (error) {
            return next(error);
        }
    });
}

async function requireBookOwner(req, res, next) {
    try {
        const book = await Book.findById(req.params.id);
        if (!book) return res.status(404).json({ error: 'Book not found' });
        if (String(book.ownerId) !== String(req.userId)) {
            return res.status(403).json({ error: 'You are not allowed to edit this book' });
        }
        req.book = book;
        return next();
    } catch (error) {
        return next(error);
    }
}

// Create book - Logged
router.post('/add', isLogUser, handleUpload, async (req, res) => {
    let image;
    try {
        const { title, url, additionalInfo } = req.body || {};
        const fieldError = bookFieldError(req.body);
        if (fieldError) return res.status(400).json({ error: fieldError });

        if (!req.file) {
            return res.status(400).json({
                error: 'Image file is required',
            });
        }

        const user = await User.findById(req.userId);

        if (!user) {
            return res.status(401).json({ error: 'User not found' });
        }
        image = await uploadBookImage(req.file);
        const newBook = await Book.create({
            title: title.trim(),
            image,
            url: url.trim(),
            additionalInfo: additionalInfo.trim(),
            ownerId: req.userId,
            submittedByEmail: user.email,
            status: 'pending',
        });

        image = undefined;
        res.status(201).json(presentBook(newBook));
    } catch (error) {
        await cleanupBookCover(image, req);
        logFailure('book_create_failed', req);

        res.status(500).json({
            error: 'Failed to create book',
        });
    }
});

// MongoDB execution limits, network failures, shutdown and replica-set transitions.
const unavailableReadCodes = new Set([
    50, 262, // MaxTimeMSExpired, ExceededTimeLimit
    6, 7, 89, 9001, // host, network and socket errors
    91, 11600, // shutdown
    134, 189, 10107, 11602, 13435, 13436, // primary / read concern unavailable
]);

function catalogUnavailable(error) {
    return error instanceof mongo.MongoNetworkError ||
        error instanceof mongo.MongoServerSelectionError ||
        error instanceof mongo.MongoOperationTimeoutError ||
        error instanceof mongo.MongoServerClosedError ||
        // Driver 7.9.1 does not export the wait queue error constructor.
        (error instanceof mongo.MongoDriverError && error.name === 'MongoWaitQueueTimeoutError') ||
        (error instanceof mongo.MongoServerError && unavailableReadCodes.has(error.code));
}

// Public catalog - show only approved books
router.get('/', async (req, res) => {
    try {
        // Await all batches and driver cleanup. A cursor abort can race an in-flight getMore.
        const approvedBooks = await req.app.locals.CatalogBook.find({ status: 'approved' }, publicBookFields, {
            maxTimeMS: 1500,
        });
        res.json(approvedBooks.map(presentBook));
    } catch (error) {
        const status = catalogUnavailable(error) ? 503 : 500;
        logFailure('catalog_read_failed', req, status);
        return res.status(status).json({ error: 'Failed to load books' });
    }
});

router.get('/mine', isLogUser, async (req, res) => {
    try {
        const books = await Book.find(
            { ownerId: req.userId },
            'title image status',
        ).sort({ _id: -1 });
        res.json(books.map(presentBook));
    } catch (error) {
        logFailure('submissions_read_failed', req);
        res.status(500).json({ error: 'Failed to load your submissions' });
    }
});

router.get('/mine/:id', isLogUser, async (req, res) => {
    try {
        const book = await Book.findOne(
            { _id: req.params.id, ownerId: req.userId },
            publicBookFields,
        );
        if (!book) return res.status(404).json({ error: 'Submission not found' });
        res.json(presentBook(book));
    } catch (error) {
        logFailure('submission_read_failed', req);
        res.status(500).json({ error: 'Failed to load your submission' });
    }
});

// Admin - Get all pending books
router.get('/admin/pending', isAdmin, async (req, res) => {
    try {
        const pendingBooks = await Book.find({ status: 'pending' }).sort({
            _id: -1,
        });

        res.status(200).json(pendingBooks.map(presentBook));
    } catch (error) {
        logFailure('moderation_list_failed', req);

        res.status(500).json({
            error: 'Failed to load pending books',
        });
    }
});

// Admin - Approve book
router.patch('/admin/:id/approve', isAdmin, async (req, res) => {
    try {
        const book = await Book.findOneAndUpdate(
            { _id: req.params.id, status: 'pending' },
            { $set: { status: 'approved' } },
            { returnDocument: 'after', runValidators: true },
        );

        if (!book) {
            return res.status(404).json({
                error: 'Pending book not found',
            });
        }

        res.status(200).json({
            message: 'Book approved successfully',
            book: presentBook(book),
        });
    } catch (error) {
        logFailure('book_approve_failed', req);

        res.status(500).json({
            error: 'Failed to approve book',
        });
    }
});

// Admin - Reject book
router.patch('/admin/:id/reject', isAdmin, async (req, res) => {
    try {
        const book = await Book.findOneAndUpdate(
            { _id: req.params.id, status: 'pending' },
            { $set: { status: 'rejected' } },
            { returnDocument: 'after', runValidators: true },
        );

        if (!book) {
            return res.status(404).json({
                error: 'Pending book not found',
            });
        }

        res.status(200).json({
            message: 'Book rejected successfully',
            book: presentBook(book),
        });
    } catch (error) {
        logFailure('book_reject_failed', req);

        res.status(500).json({
            error: 'Failed to reject book',
        });
    }
});

router.get('/:id', async (req, res) => {
    try {
        const bookId = req.params.id;
        const oneBook = await Book.findOne({ _id: bookId, status: 'approved' }, publicBookFields);
        if (!oneBook) return res.status(404).json({ error: 'Book not found' });
        res.json(presentBook(oneBook));
    } catch (error) {
        logFailure('book_details_failed', req);
        res.status(500).json({ error: 'Failed to load book' });
    }
});

// Edit book - Logged and owner
router.put('/:id', isLogUser, requireBookOwner, handleUpload, async (req, res) => {
    let image;
    try {
        const bookId = req.params.id;
        const bookDetails = req.book;
        const { title, url, additionalInfo } = req.body || {};
        const fieldError = bookFieldError(req.body, true);
        if (fieldError) return res.status(400).json({ error: fieldError });

        const updateInfo = {
            status: 'pending',
        };

        if (title !== undefined) updateInfo.title = title.trim();
        if (url !== undefined) updateInfo.url = url.trim();
        if (additionalInfo !== undefined)
            updateInfo.additionalInfo = additionalInfo.trim();
        const filter = { _id: bookId, ownerId: req.userId };
        if (req.file) {
            image = await uploadBookImage(req.file);
            updateInfo.image = image;
            filter.image = bookDetails.image ?? null;
        }

        const editedBook = await Book.findOneAndUpdate(
            filter,
            { $set: updateInfo },
            {
                returnDocument: 'after',
                runValidators: true,
            },
        );

        if (!editedBook) {
            await cleanupBookCover(image, req);
            return res.status(409).json({ error: 'This submission changed. Reload and try again.' });
        }
        if (image) {
            image = undefined;
            await cleanupBookCover(bookDetails.image, req);
        }

        res.json(presentBook(editedBook));
    } catch (error) {
        await cleanupBookCover(image, req);
        logFailure('book_update_failed', req);
        res.status(500).json({
            error: 'Failed to update book',
        });
    }
});

// Delete book - Logged and owner
router.delete('/:id', isLogUser, async (req, res) => {
    try {
        const bookId = req.params.id;
        const bookDetails = await Book.findById(bookId);

        if (!bookDetails) {
            return res.status(404).json({
                error: 'Book not found',
            });
        }

        if (String(bookDetails.ownerId) !== String(req.userId)) {
            return res.status(403).json({
                error: 'You are not allowed to delete this book',
            });
        }

        const deletedBook = await Book.findOneAndDelete({ _id: bookId, ownerId: req.userId });
        if (!deletedBook) return res.status(404).json({ error: 'Book not found' });
        await cleanupBookCover(deletedBook.image, req);

        res.json({
            message: 'Book deleted successfully',
        });
    } catch {
        logFailure('book_delete_failed', req);
        res.status(500).json({
            error: 'Failed to delete book',
        });
    }
});

module.exports = router;
