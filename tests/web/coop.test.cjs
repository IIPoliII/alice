// Check a running co-op relay: COOP_URL picks one, otherwise the local relay starts.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const http = require('node:http');
const {join} = require('node:path');
const {after, before, test} = require('node:test');
const {setTimeout} = require('node:timers/promises');

let url = process.env.COOP_URL, server;
before(async () => {
    if (url) return;
    server = spawn(process.execPath, [join(__dirname, '../../tools/coop_server.js'), '8099']);
    url = (await new Promise(done => server.stdout.once('data', done))).toString().trim();
});
after(() => server?.kill());

const newCode = () => randomUUID().replaceAll('-', '').slice(0, 6);

function enter(role, code, seat = randomUUID()) {
    const socket = new WebSocket(url.replace('http', 'ws') + 'coop?' + new URLSearchParams({[role]: code, seat}));
    socket.binaryType = 'arraybuffer';
    const inbox = [], waiting = [];
    const push = item => waiting.length ? waiting.shift()(item) : inbox.push(item);
    socket.onmessage = ({data}) => push(typeof data === 'string' ? data : [...new Uint8Array(data)]);
    return {
        seat,
        // The relay said goodbye. Waiting for the connection itself to end depends on the server's linger.
        async dismissed() {
            for (let i = 0; i < 100 && socket.readyState < WebSocket.CLOSING; i++) await setTimeout(20);
            assert.ok(socket.readyState >= WebSocket.CLOSING);
        },
        send: data => socket.send(data), leave: () => socket.close(1000),
        next: () => inbox.length ? Promise.resolve(inbox.shift()) : new Promise((done, fail) => {
            const timer = globalThis.setTimeout(() => fail(Error('no answer')), 5000);
            waiting.push(item => { clearTimeout(timer); done(item); });
        }),
    };
}

async function pair() {
    const code = newCode(), host = enter('host', code);
    assert.equal(await host.next(), 'alone');
    const guest = enter('join', code);
    assert.equal(await host.next(), 'together');
    assert.equal(await guest.next(), 'together');
    return {code, host, guest};
}

// An upgrade request the WebSocket class cannot send. Resolves to the status.
function upgrade(query, headers = {}) {
    return new Promise((done, fail) => {
        const request = http.request(url + 'coop?' + query, {headers: {
            Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': 13,
            'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', ...headers}});
        request.on('response', response => { response.resume(); done(response.statusCode); });
        request.on('upgrade', (response, socket) => { done(101); request.dropped = () => socket.destroy(); globalThis.setTimeout(request.dropped, 300); });
        request.on('error', fail);
        request.end();
    });
}

test('packets reach the other player only, whole and in order', async () => {
    const {host, guest} = await pair();
    const large = Array.from({length: 1400}, (_, i) => i & 255);
    host.send(Uint8Array.of(1));
    host.send(Uint8Array.from(large));
    guest.send(Uint8Array.of(3));
    assert.deepEqual(await guest.next(), [1]);
    assert.deepEqual(await guest.next(), large);
    assert.deepEqual(await host.next(), [3]);
});

test('text is never relayed', async () => {
    const {host, guest} = await pair();
    host.send('ping');
    host.send(Uint8Array.of(9));
    assert.deepEqual(await guest.next(), [9]);
});

test('unknown and full rooms are refused', async () => {
    const lost = enter('join', newCode());
    assert.equal(await lost.next(), 'missing');
    await lost.dismissed();
    const {code, host, guest} = await pair();
    for (const role of ['join', 'host']) assert.equal(await enter(role, code).next(), 'full');
    host.send(Uint8Array.of(5));
    assert.deepEqual(await guest.next(), [5]);
});

test('a guest may leave and another may come', async () => {
    const {code, host, guest} = await pair();
    guest.leave();
    assert.equal(await host.next(), 'alone');
    assert.equal(await enter('join', code).next(), 'together');
    assert.equal(await host.next(), 'together');
});

test('the host leaving ends the game', async () => {
    const {code, host, guest} = await pair();
    host.leave();
    await guest.dismissed();
    assert.equal(await enter('join', code).next(), 'missing');
});

test('a returning player takes their own seat back', async () => {
    const {code, host, guest} = await pair();
    const again = enter('host', code, host.seat);
    assert.equal(await again.next(), 'together');
    assert.equal(await guest.next(), 'together');
    await host.dismissed();
    guest.send(Uint8Array.of(7));
    assert.deepEqual(await again.next(), [7]);
});

test('a host who loses the network keeps the room', async () => {
    const code = newCode(), seat = randomUUID();
    assert.equal(await upgrade(new URLSearchParams({host: code, seat})), 101);
    const guest = enter('join', code);
    assert.equal(await guest.next(), 'together');
    assert.equal(await guest.next(), 'away');
    assert.equal(await enter('host', code, seat).next(), 'together');
});

test('malformed and foreign requests never open a room', async () => {
    const good = new URLSearchParams({host: newCode(), seat: randomUUID()});
    assert.equal(await upgrade(good, {Origin: 'https://example.com'}), 403);
    assert.equal(await upgrade('host=../../x&seat=1'), 400);
    assert.equal(await upgrade(''), 400);
});
