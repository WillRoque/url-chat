const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

const script = readFileSync(__dirname + '/../dashboard/dashboard.js', 'utf8');
const time = new Date(2026, 0, 2, 0, 5).getTime();
const first = { roomId: 'r1', url: 'https://example.org/a', sender: 'u1', name: 'Ada', text: 'one', time };
const messages = [
    first,
    { ...first, sender: 'u10', text: 'two', time: time - 600000 },
    { ...first, roomId: 'r10', url: 'http://example.org/b', text: 'three', time: time - 700000 },
    { ...first, text: 'four', time: time - 800000 }
];

// Run the actual client script with a small in-memory table and no network access.
function element(tag) {
    return {
        tag, value: '', children: [],
        setAttribute(name, value) { this[name] = String(value); },
        append(child) {
            this.children.push(child);
            return child;
        },
        replaceChildren() { this.children.length = 0; },
        insertRow() { return this.append(element('tr')); },
        insertCell() { return this.append(element('td')); }
    };
}

async function dashboard(data = messages) {
    const tabs = ['Messages', 'Rooms', 'Users'].map(textContent => ({ ...element('button'), textContent }));
    const nodes = {};
    const document = {
        querySelector: selector => nodes[selector] ??= element(selector),
        querySelectorAll: () => tabs,
        createElement: element
    };
    const fetch = async () => ({ ok: true, json: async () => data });
    await runInNewContext(script, { document, fetch });
    return {
        rows: nodes.tbody.children, tabs, search: nodes['[type=search]'],
        date: nodes['[type=date]'], clear: nodes['#clear']
    };
}

test('only HTTP and HTTPS room labels link out, separately from the filter button', async () => {
    const urls = ['https://example.org/a', 'http://example.org', 'Hidden URL', 'javascript:alert(1)'];
    const { rows } = await dashboard(urls.map(url => ({ ...first, url })));
    urls.forEach((url, i) => {
        const [label, filter] = rows[i].children[3].children;
        if (i < 2) {
            assert.equal(label.tag, 'a');
            assert.equal(label.href, url);
            assert.equal(label.textContent, url);
            assert.equal(label.target, '_blank');
            assert.equal(label.rel, 'noopener noreferrer');
        } else {
            assert.equal(label, 'Hidden URL');
        }
        assert.equal(filter.tag, 'button');
    });
});

test('room and user filters match exact IDs until typing or clearing', async () => {
    const { rows, search, clear } = await dashboard();
    const texts = () => rows.map(row => row.children[2].textContent);
    rows[0].children[3].children[1].onclick();
    assert.deepEqual(texts(), ['one', 'two', 'four']);
    search.value = 'THREE';
    search.oninput();
    assert.deepEqual(texts(), ['three']);
    rows[0].children[1].children[0].onclick();
    assert.deepEqual(texts(), ['one', 'three', 'four']);
    clear.onclick();
    assert.equal(rows.length, 4);
    assert.equal(search.value, '');
});

test('local dates exclude malformed timestamps without dropping valid rows', async () => {
    const invalid = [undefined, null, 'bad', {}, 1e30].map(time => ({ ...first, time }));
    const { rows, date, clear } = await dashboard([...messages, ...invalid]);
    for (const row of rows.slice(messages.length)) assert.equal(row.children[0].textContent, 'Unknown time');
    date.value = '2026-01-02';
    date.oninput();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].children[2].textContent, 'one');
    clear.onclick();
    assert.equal(rows.length, messages.length + invalid.length);
});

test('room and user rankings count distinct participants and rooms and show latest activity', async () => {
    const { rows, tabs } = await dashboard([...messages, { ...first, sender: 'u2', time: time - 900000 }]);
    const counts = () => rows.map(row => row.children.slice(2).map(cell => Number(cell.textContent)));
    tabs[1].onclick();
    assert.deepEqual(counts(), [[4, 3], [1, 1]]);
    assert.equal(rows[0].children[1].children[0].href, first.url);
    assert.equal(rows[0].children[0].textContent, new Date(time).toLocaleString());
    tabs[2].onclick();
    assert.deepEqual(counts(), [[3, 2], [1, 1], [1, 1]]);
    assert.equal(rows[0].children[0].textContent, new Date(time).toLocaleString());
});
