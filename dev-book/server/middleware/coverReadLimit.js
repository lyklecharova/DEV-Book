function createCoverReadLimit({ clock = Date.now, maxRequests = 240, maxActive = 32, maxSources = 4096 } = {}) {
    let active = 0;
    let window = -1;
    const counts = new Map();

    return (req, res) => {
        const now = clock();
        const currentWindow = Math.floor(now / 60_000);
        if (window !== currentWindow) {
            counts.clear();
            window = currentWindow;
        }

        const source = req.ip;
        const count = counts.get(source) ?? 0;
        if (count >= maxRequests || (!counts.has(source) && counts.size >= maxSources)) {
            res.set('Retry-After', String(Math.ceil((60_000 - now % 60_000) / 1000)));
            res.status(429).json({ error: 'Too many cover requests' });
            return null;
        }
        counts.set(source, count + 1);
        if (active >= maxActive) {
            res.set('Retry-After', '2');
            res.status(503).json({ error: 'Cover service busy' });
            return null;
        }

        active++;
        return () => { active--; };
    };
}

module.exports = { createCoverReadLimit };
