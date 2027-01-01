// Serve the built player and relay game packets between the two players of a
// room: node tools/coop_server.js [port] [site folder]. Loopback only.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const {admit, announce, depart, readEntry, sameOrigin} = require('../deploy/room.mjs');

const site = path.resolve(process.argv[3] || path.join(__dirname, '..', 'build', 'wasm', 'site'));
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

// A frame from the server: game packets (binary) are small, so 16-bit lengths
// suffice. Text frames tell a page where its room stands.
function frame(body, opcode = 2) {
    const head = body.length < 126 ? Buffer.from([0x80 | opcode, body.length])
        : Buffer.from([0x80 | opcode, 126, body.length >> 8, body.length & 255]);
    return Buffer.concat([head, body]);
}
const goodbye = Buffer.from([0x88, 2, 1000 >> 8, 1000 & 255]);

server.on('upgrade', (request, socket) => {
    const {host, origin, 'sec-websocket-key': key} = request.headers;
    const url = new URL(request.url, 'http://localhost');
    const entry = readEntry(url);
    if (url.pathname !== '/coop' || !key || !entry || !sameOrigin(origin, host)) {
        return socket.end('HTTP/1.1 ' + (entry ? '403 Forbidden' : '400 Bad Request') + '\r\n\r\n');
    }
    const accept = crypto.createHash('sha1')
        .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n' +
        'Connection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');

    const room = rooms.get(entry.code) || rooms.set(entry.code, new Set()).get(entry.code);
    const player = {
        role: entry.role, seat: entry.seat,
        send: data => socket.write(typeof data === 'string' ? frame(Buffer.from(data), 1) : frame(data)),
        close() { room.delete(player); socket.end(goodbye); },
    };
    const {refusal, previous} = admit([...room], player);
    if (refusal) {
        player.send(refusal);
        player.close();
        if (!room.size) rooms.delete(entry.code);
    } else {
        previous?.close();
        room.add(player);
        announce([...room]);
    }

    let closed = 1006; // no close frame seen: the connection was lost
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
            if (opcode === 8) {
                closed = body.length > 1 ? body.readUInt16BE(0) : 1000;
                return socket.end(goodbye);
            }
            if (opcode !== 2 || !room.has(player)) continue;
            for (const other of room) if (other !== player) other.send(body);
        }
    });
    socket.on('error', () => socket.destroy());
    socket.on('end', () => socket.end());
    socket.on('close', () => {
        if (room.delete(player)) depart([...room], player.role, closed);
        if (!room.size) rooms.delete(entry.code);
    });
});

const port = Number(process.argv[2]) || 8082;
server.listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/`));
