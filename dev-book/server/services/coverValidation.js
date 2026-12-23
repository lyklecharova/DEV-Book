const sharp = require('sharp');
const { MAX_BYTES } = require('./storage');

const formats = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const maxPixels = 8_000_000;
const maxSide = 4096;
const maxConcurrent = 2;
let active = 0;

function coverFormat(buffer) {
    if (buffer.length < 12) return null;
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
    if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
    if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
    return null;
}

async function validateCover(file) {
    if (file.buffer.length > MAX_BYTES) return 413;
    const format = coverFormat(file.buffer);
    if (!format || formats[format] !== file.mimetype) return 400;
    if (active >= maxConcurrent) return 503;
    active++;
    try {
        const image = sharp(file.buffer, { failOn: 'warning', limitInputPixels: maxPixels });
        const { format: decodedFormat, width, height, pages } = await image.metadata();
        if (decodedFormat !== format || !width || !height || width > maxSide || height > maxSide ||
            width * height > maxPixels || (pages ?? 1) !== 1) return 400;
        // Force a full pixel decode before storing the original bytes.
        await image.raw().toBuffer();
        return null;
    } catch {
        return 400;
    } finally {
        active--;
    }
}

module.exports = { validateCover };
