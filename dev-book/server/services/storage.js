const { Storage } = require('@google-cloud/storage');
const { randomUUID } = require('node:crypto');
const { logFailure } = require('./logger');

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BYTES = 2 * 1024 * 1024;
const coverTypes = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

function managedCoverName(imageUrl) {
    const bucket = process.env.GCS_BUCKET;
    if (!bucket || typeof imageUrl !== 'string') return null;
    const prefix = `https://storage.googleapis.com/${bucket}/`;
    if (!imageUrl.startsWith(prefix)) return null;
    const name = imageUrl.slice(prefix.length);
    return /^\d+-[a-f0-9]+\.(jpg|png|webp)$(?![\s\S])/.test(name) ? name : null;
}

function openBookCover(name) {
    return {
        type: coverTypes[name.split('.').at(-1)],
        stream: getBucket().file(name).createReadStream({ decompress: false }),
    };
}

function extensionFor(mime) {
    if (mime === 'image/jpeg') return 'jpg';
    if (mime === 'image/png') return 'png';
    if (mime === 'image/webp') return 'webp';
    return null;
}

function getBucket() {
    const bucketName = process.env.GCS_BUCKET;
    if (!bucketName) {
        throw new Error('GCS_BUCKET is not set');
    }
    return new Storage().bucket(bucketName);
}

async function uploadBookImage(file) {
    if (!file || !ALLOWED_TYPES.has(file.mimetype) || file.size > MAX_BYTES) {
        const error = new Error('Image must be a JPEG, PNG, or WebP under 2 MB');
        error.status = 400;
        throw error;
    }

    const filename = `${Date.now()}-${randomUUID().replaceAll('-', '')}.${extensionFor(file.mimetype)}`;
    const bucket = getBucket();

    await bucket.file(filename).save(file.buffer, {
        contentType: file.mimetype,
        resumable: false,
        preconditionOpts: { ifGenerationMatch: 0 },
    });

    return `https://storage.googleapis.com/${bucket.name}/${filename}`;
}

async function deleteBookImage(imageUrl) {
    const filename = managedCoverName(imageUrl);
    if (!filename) return;

    try {
        await getBucket().file(filename).delete({ ignoreNotFound: true });
    } catch {
        logFailure('cover_cleanup_failed');
    }
}

module.exports = {
    uploadBookImage,
    deleteBookImage,
    managedCoverName,
    openBookCover,
    ALLOWED_TYPES,
    MAX_BYTES,
};
