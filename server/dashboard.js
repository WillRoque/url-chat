const http = require('node:http');
const { timingSafeEqual } = require('node:crypto');
const { readFile } = require('node:fs');

const assets = new Map([
    ['/', ['text/html', 'index.html']],
    ['/dashboard.js', ['text/javascript', 'dashboard.js']],
    ['/style.css', ['text/css', 'style.css']]
]);

function displayUrl(room, showPaths) {
    try {
        const url = new URL(room);
        if (['http:', 'https:'].includes(url.protocol)) {
            return url.origin + (showPaths ? url.pathname : '');
        }
    } catch {
        // Never fall back to the raw room value.
    }
    return 'Hidden URL';
}

function recentMessages(db, showPaths, callback) {
    db.collection('chatRooms').aggregate([
        { $unwind: '$messages' },
        { $sort: { 'messages.timestamp': -1, _id: 1 } },
        { $limit: 500 },
        { $lookup: {
            from: 'users', localField: 'messages.senderId', foreignField: '_id', as: 'users'
        } },
        { $project: {
            room: 1, sender: '$messages.senderId', name: { $arrayElemAt: ['$users.name', 0] },
            text: '$messages.message', time: '$messages.timestamp'
        } }
    ], (err, rows) => {
        if (err) return callback(err);
        callback(null, rows.map(row => ({
            roomId: String(row._id),
            url: displayUrl(row.room, showPaths),
            sender: String(row.sender),
            name: typeof row.name === 'string' ? row.name : '',
            text: typeof row.text === 'string' ? row.text : '',
            time: row.time
        })));
    });
}

function validateAuth(password, localOnly) {
    if (localOnly && password) throw new Error('Unset DASHBOARD_PASSWORD or disable DASHBOARD_NO_LOGIN');
    if (!localOnly && (!password || password.length < 16)) throw new Error('Set DASHBOARD_PASSWORD to at least 16 random characters');
}

function createDashboard(db, password, showPaths = false, { localOnly = false } = {}) {
    validateAuth(password, localOnly);
    const expected = localOnly ? null : Buffer.from('Basic ' + Buffer.from('admin:' + password).toString('base64'));
    return http.createServer((req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        if (localOnly) {
            const host = '127.0.0.1:' + req.socket.localPort;
            if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== host ||
                (req.headers.origin && req.headers.origin !== 'http://' + host)) {
                return res.writeHead(403).end();
            }
        } else {
            const supplied = Buffer.from(req.headers.authorization || '');
            if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
                res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="URL Chat admin", charset="UTF-8"' });
                return res.end();
            }
        }
        if (req.method !== 'GET') return res.writeHead(405).end();
        if (req.url === '/messages') {
            return recentMessages(db, showPaths, (err, messages) => {
                if (err) return res.writeHead(503).end();
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(messages));
            });
        }
        const asset = assets.get(req.url);
        if (!asset) return res.writeHead(404).end();
        readFile(__dirname + '/../dashboard/' + asset[1], (err, content) => {
            if (err) return res.writeHead(500).end();
            res.writeHead(200, { 'Content-Type': asset[0] + '; charset=utf-8' });
            res.end(content);
        });
    });
}

if (require.main === module) {
    const env = process.env;
    const localOnly = env.DASHBOARD_NO_LOGIN === 'true';
    validateAuth(env.DASHBOARD_PASSWORD, localOnly);
    for (const key of ['MONGODB_USER', 'MONGODB_PASSWORD']) {
        if (!env[key]) throw new Error('Missing required environment variable ' + key);
    }
    const port = Number(env.DASHBOARD_PORT || 3100);
    const mongoPort = Number(env.DASHBOARD_MONGO_PORT || 27017);
    if (![port, mongoPort].every(p => Number.isInteger(p) && p > 0 && p <= 65535)) {
        throw new Error('Invalid dashboard or MongoDB port');
    }
    const user = encodeURIComponent(env.MONGODB_USER);
    const pass = encodeURIComponent(env.MONGODB_PASSWORD);
    const uri = `mongodb://${user}:${pass}@127.0.0.1:${mongoPort}/urlChat`;
    require('mongodb').MongoClient.connect(uri, (err, db) => {
        if (err) throw new Error('Dashboard could not connect to MongoDB');
        createDashboard(db, env.DASHBOARD_PASSWORD, env.DASHBOARD_SHOW_PATHS === 'true', { localOnly })
            .listen(port, '127.0.0.1', () => console.log('Dashboard at http://127.0.0.1:' + port));
    });
}

module.exports = { createDashboard };
