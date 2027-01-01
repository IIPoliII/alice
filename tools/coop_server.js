// Serve the built player and relay game packets between the two players of a
// room: node tools/coop_server.js [port]. Loopback only.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const site = path.join(__dirname, '..', 'build', 'wasm', 'site');
const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
    '.wasm': 'application/wasm', '.svg': 'image/svg+xml'};
const rooms = new Map();

const server = http.createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = path.join(site, name === '/' ? 'index.html' : name);
    if (!file.startsWith(site + path.sep)) return response.writeHead(403).end();
    fs.readFile(file, (error, data) => {
        if (error) return response.writeHead(404).end();
        response.writeHead(200, {'Content-Type': types[path.extname(file)] || 'application/octet-stream'});
        response.end(data);
    });
});

// A binary frame from the server: game packets are small, so 16-bit lengths suffice.
function frame(body) {
    const head = body.length < 126 ? Buffer.from([0x82, body.length])
        : Buffer.from([0x82, 126, body.length >> 8, body.length & 255]);
    return Buffer.concat([head, body]);
}

server.on('upgrade', (request, socket) => {
    const url = new URL(request.url, 'http://localhost');
    const key = request.headers['sec-websocket-key'];
    if (url.pathname !== '/coop' || !key) return socket.destroy();
    const accept = crypto.createHash('sha1')
        .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n' +
        'Connection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');

    const name = url.searchParams.get('room') || '';
    const room = rooms.get(name) || rooms.set(name, new Set()).get(name);
    room.add(socket);

    let pending = Buffer.alloc(0);
    socket.on('data', chunk => {
        pending = Buffer.concat([pending, chunk]);
        for (;;) {
            if (pending.length < 2) return;
            let length = pending[1] & 127, at = 2;
            if (length === 127 || !(pending[1] & 128)) return socket.destroy();
            if (length === 126) {
                if (pending.length < 4) return;
                length = pending.readUInt16BE(2);
                at = 4;
            }
            if (pending.length < at + 4 + length) return;
            const opcode = pending[0] & 15;
            const mask = pending.subarray(at, at + 4);
            const body = Buffer.from(pending.subarray(at + 4, at + 4 + length));
            for (let i = 0; i < body.length; ++i) body[i] ^= mask[i % 4];
            pending = pending.subarray(at + 4 + length);
            if (opcode === 8) return socket.end();
            if (opcode !== 2) continue;
            for (const other of room) if (other !== socket) other.write(frame(body));
        }
    });
    socket.on('error', () => socket.destroy());
    socket.on('close', () => {
        room.delete(socket);
        if (!room.size) rooms.delete(name);
    });
});

const port = Number(process.argv[2]) || 8082;
server.listen(port, '127.0.0.1', () => console.log(
    `host: http://localhost:${port}/?host=alice\njoin: http://localhost:${port}/?join=alice`));
