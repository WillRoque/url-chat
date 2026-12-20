const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createDashboard } = require('./dashboard');

const password = '0123456789abcdef';
const headers = { authorization: 'Basic ' + Buffer.from('admin:' + password).toString('base64') };

async function start(t, aggregate, paths) {
    const server = createDashboard({ collection: () => ({ aggregate }) }, password, paths);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    return 'http://127.0.0.1:' + server.address().port;
}

test('rejects conflicting login settings before connecting to MongoDB', () => {
    assert.throws(() => createDashboard({}, password, false, { localOnly: true }), /DASHBOARD_NO_LOGIN/);
    const result = spawnSync(process.execPath, [require.resolve('./dashboard')], {
        env: { DASHBOARD_NO_LOGIN: 'true', DASHBOARD_PASSWORD: password }, encoding: 'utf8'
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /DASHBOARD_PASSWORD.*DASHBOARD_NO_LOGIN/);
    assert.ok(!result.stderr.includes(password));
});

for (const missing of ['MONGODB_USER', 'MONGODB_PASSWORD']) {
    test('startup identifies missing or empty ' + missing, () => {
        for (const value of [undefined, '']) {
            const env = { DASHBOARD_NO_LOGIN: 'true', MONGODB_USER: 'test-user', MONGODB_PASSWORD: 'test-secret' };
            if (value === undefined) delete env[missing];
            else env[missing] = value;
            const result = spawnSync(process.execPath, [require.resolve('./dashboard')], { env, encoding: 'utf8' });
            assert.equal(result.status, 1);
            assert.ok(result.stderr.includes('Missing required environment variable ' + missing));
            assert.doesNotMatch(result.stderr, /test-user|test-secret/);
        }
    });
}

test('requires a password and protects all routes before database access', async t => {
    assert.throws(() => createDashboard({}, ''), /DASHBOARD_PASSWORD/);
    assert.throws(() => createDashboard({}, password.slice(1)), /DASHBOARD_PASSWORD/);
    const url = await start(t, () => assert.fail());
    for (const route of ['/', '/dashboard.js', '/style.css', '/messages']) {
        assert.equal((await fetch(url + route)).status, 401);
    }
    assert.equal((await fetch(url + '/messages', { headers: { authorization: 'Basic wrong' } })).status, 401);
    const authorization = 'Basic ' + Buffer.from('admin:' + password.slice(0, -1) + 'x').toString('base64');
    assert.equal((await fetch(url + '/messages', { headers: { authorization } })).status, 401);
    assert.equal((await fetch(url + '/unknown', { headers })).status, 404);
    assert.equal((await fetch(url + '/', { headers })).status, 200);
    assert.equal((await fetch(url + '/messages', { headers, method: 'POST' })).status, 405);
});

test('local mode allows loopback without credentials and rejects foreign hosts and origins', async t => {
    const db = { collection: () => ({ aggregate: (_, done) => done(null, []) }) };
    const server = createDashboard(db, undefined, true, { localOnly: true });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const url = 'http://127.0.0.1:' + server.address().port;
    for (const route of ['/', '/dashboard.js', '/style.css', '/messages']) {
        assert.equal((await fetch(url + route)).status, 200);
    }
    assert.equal((await fetch(url + '/messages', { headers: { origin: 'https://example.org' } })).status, 403);
    for (const host of ['example.org', 'localhost:' + server.address().port]) {
        const status = await new Promise((resolve, reject) => {
            require('node:http').get(url + '/messages', { headers: { host } }, res => {
                res.resume();
                resolve(res.statusCode);
            }).on('error', reject);
        });
        assert.equal(status, 403);
    }
});

test('serializes IDs as strings and only includes string names and message text', async t => {
    const url = await start(t, (_, done) => done(null, [
        { _id: 1, sender: 2, name: 'Ada', text: 'Hello' },
        { _id: 3, sender: 4, name: {}, text: ['private'] }
    ]));
    const response = await fetch(url + '/messages', { headers });
    assert.deepEqual(await response.json(), [
        { roomId: '1', sender: '2', name: 'Ada', text: 'Hello', url: 'Hidden URL' },
        { roomId: '3', sender: '4', name: '', text: '', url: 'Hidden URL' }
    ]);
});

for (const paths of [false, true]) {
    test('redacts URLs before serialization with paths enabled = ' + paths, async t => {
        const url = await start(t, (pipeline, done) => {
            assert.ok(pipeline.some(stage => stage.$limit === 500));
            done(null, ['https://secret:secret@example.org/watch?id=secret#secret',
                'https://example.org/watch?id=other', 'file:///secret', 'invalid secret']
                .map((room, i) => ({ room, _id: i, sender: '123', text: 'hello', time: 123 })));
        }, paths);
        const response = await fetch(url + '/messages', { headers });
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const rows = await response.json();
        assert.doesNotMatch(JSON.stringify(rows), /secret/);
        assert.equal(rows[0].url, 'https://example.org' + (paths ? '/watch' : ''));
        assert.notEqual(rows[0].roomId, rows[1].roomId);
        assert.equal(rows[2].url, 'Hidden URL');
        assert.equal(rows[3].url, 'Hidden URL');
    });
}

test('database errors do not disclose details', async t => {
    const url = await start(t, (_, done) => done(new Error('private')));
    const response = await fetch(url + '/messages', { headers });
    assert.equal(response.status, 503);
    assert.equal(await response.text(), '');
});
