const search = document.querySelector('[type=search]');
const date = document.querySelector('[type=date]');
const tabs = document.querySelectorAll('nav button');
const head = document.querySelector('thead');
const body = document.querySelector('tbody');
const statusLine = document.querySelector('#status');
const refresh = document.querySelector('#refresh');
let messages = [];
let view = 'Messages';
let selection;

function showView(tab) {
    view = tab.textContent;
    tabs.forEach(button => button.setAttribute('aria-pressed', button === tab));
    render();
}

function identity(cell, message, key) {
    const button = document.createElement('button');
    const id = message[key];
    if (key === 'sender') {
        button.textContent = message.name || 'Unnamed';
    } else {
        if (/^https?:\/\//i.test(message.url)) {
            const link = document.createElement('a');
            link.href = message.url;
            link.textContent = message.url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            cell.append(link);
        } else {
            cell.append('Hidden URL');
        }
        button.title = 'Show messages in this room';
        button.setAttribute('aria-label', 'Show messages in room ' + id);
    }
    const detail = document.createElement('small');
    detail.textContent = id;
    button.append(detail);
    button.onclick = () => {
        selection = { key, id };
        search.value = id;
        showView(tabs[0]);
    };
    cell.append(button);
}

function messageDate(time) {
    if (!Number.isFinite(time)) return null;
    const instant = new Date(time);
    return Number.isNaN(instant.getTime()) ? null : instant;
}

function localDay(time) {
    const instant = messageDate(time);
    if (!instant) return '';
    const year = String(instant.getFullYear()).padStart(4, '0');
    const month = String(instant.getMonth() + 1).padStart(2, '0');
    const day = String(instant.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function render() {
    const query = search.value.trim().toLowerCase();
    const filtered = messages.filter(message => {
        if (date.value && localDay(message.time) !== date.value) return false;
        if (selection) return message[selection.key] === selection.id;
        return [message.url, message.roomId, message.sender, message.name, message.text]
            .some(value => value.toLowerCase().includes(query));
    });
    const listing = view === 'Messages';
    const rooms = view === 'Rooms';
    const columns = listing ? ['Sent', 'User', 'Message', 'Room'] :
        ['Last active', rooms ? 'Room' : 'User', 'Messages', rooms ? 'Users' : 'Rooms'];
    head.replaceChildren();
    body.replaceChildren();
    const header = head.insertRow();
    for (const column of columns) {
        const th = document.createElement('th');
        th.textContent = column;
        header.append(th);
    }
    document.querySelector('#empty').hidden = filtered.length > 0;
    const groups = new Map();
    const key = rooms ? 'roomId' : 'sender';
    for (const message of filtered) {
        const id = message[key];
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id).push(message);
    }
    const rows = listing ? filtered.map(item => [item]) : [...groups.values()].sort((a,b) => b.length - a.length);
    for (const group of rows) {
        const message = group[0];
        const row = body.insertRow();
        row.insertCell().textContent = messageDate(message.time)?.toLocaleString() ?? 'Unknown time';
        identity(row.insertCell(), message, key);
        if (listing) {
            row.insertCell().textContent = message.text;
            identity(row.insertCell(), message, 'roomId');
        } else {
            row.insertCell().textContent = group.length;
            row.insertCell().textContent = new Set(group.map(item => rooms ? item.sender : item.roomId)).size;
        }
    }
}

async function load() {
    refresh.disabled = true;
    statusLine.textContent = 'Loading messages…';
    try {
        const response = await fetch('/messages');
        if (!response.ok) throw new Error();
        messages = await response.json();
        const users = new Set(messages.map(message => message.sender)).size;
        const rooms = new Set(messages.map(message => message.roomId)).size;
        statusLine.textContent = `${messages.length} messages · ${rooms} rooms · ${users} users across the latest 500 messages`;
    } catch {
        messages = [];
        statusLine.textContent = 'Could not load messages. Refresh to retry.';
    }
    refresh.disabled = false;
    render();
}

tabs.forEach(tab => tab.onclick = () => showView(tab));
search.oninput = () => {
    selection = undefined;
    render();
};
date.oninput = render;
document.querySelector('#clear').onclick = () => {
    search.value = date.value = '';
    selection = undefined;
    render();
};
refresh.onclick = load;
load();
