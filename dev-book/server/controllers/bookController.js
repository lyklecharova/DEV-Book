const express = require('express');
const multer = require('multer');
const { isValidObjectId } = require('mongoose');
const router = express.Router();
const { isLogUser, isAdmin } = require('../middleware/guards');

const Book = require('../models/Books');
const User = require('../models/User');
const { uploadBookImage, deleteBookImage, ALLOWED_TYPES, MAX_BYTES } = require('../services/storage');
const { validateCover } = require('../services/coverValidation');
const { logFailure } = require('../services/logger');

const publicBookFields = 'title image url additionalInfo ownerId';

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
        res.status(201).json(newBook);
    } catch (error) {
        await deleteBookImage(image);
        logFailure('book_create_failed', req);

        res.status(500).json({
            error: 'Failed to create book',
        });
    }
});

// Public catalog - show only approved books
router.get('/', async (req, res) => {
    try {
        const approvedBooks = await Book.find({ status: 'approved' }, publicBookFields);
        res.json(approvedBooks);
    } catch (error) {
        logFailure('catalog_read_failed', req);
        res.status(500).json({ error: 'Failed to load books' });
    }
});

router.get('/mine', isLogUser, async (req, res) => {
    try {
        const books = await Book.find(
            { ownerId: req.userId },
            'title image status',
        ).sort({ _id: -1 });
        res.json(books);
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
        res.json(book);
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

        res.status(200).json(pendingBooks);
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
            { new: true, runValidators: true },
        );

        if (!book) {
            return res.status(404).json({
                error: 'Pending book not found',
            });
        }

        res.status(200).json({
            message: 'Book approved successfully',
            book,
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
            { new: true, runValidators: true },
        );

        if (!book) {
            return res.status(404).json({
                error: 'Pending book not found',
            });
        }

        res.status(200).json({
            message: 'Book rejected successfully',
            book,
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
        res.json(oneBook);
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
                new: true,
                runValidators: true,
            },
        );

        if (!editedBook) {
            await deleteBookImage(image);
            return res.status(409).json({ error: 'This submission changed. Reload and try again.' });
        }
        if (image) {
            image = undefined;
            await deleteBookImage(bookDetails.image);
        }

        res.json(editedBook);
    } catch (error) {
        await deleteBookImage(image);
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
        await deleteBookImage(deletedBook.image);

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
