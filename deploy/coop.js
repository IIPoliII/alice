// Serve the player and relay co-op games, each room in its own Durable Object.
// Players bring their own game files: none are served or stored here.
import {DurableObject} from 'cloudflare:workers';
import {admit, announce, depart, maxPacket, readEntry, sameOrigin} from './room.mjs';

export class Room extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        // Keeps a waiting host connected without waking the room.
        ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    }

    // Who is here lives with each connection, so it survives hibernation.
    players(except) {
        return this.ctx.getWebSockets().filter(socket => socket !== except &&
            socket.readyState === WebSocket.OPEN && socket.deserializeAttachment()).map(socket => ({
            ...socket.deserializeAttachment(),
            send: data => socket.send(data),
            close: () => this.dismiss(socket),
        }));
    }

    // A dismissed connection no longer counts when its close event arrives.
    dismiss(socket) {
        socket.serializeAttachment(null);
        socket.close(1000);
    }

    fetch(request) {
        const {role, seat} = readEntry(request.url);
        const {0: client, 1: socket} = new WebSocketPair();
        const {refusal, previous} = admit(this.players(), {role, seat});
        this.ctx.acceptWebSocket(socket);
        if (refusal) {
            socket.send(refusal);
            this.dismiss(socket);
        } else {
            previous?.close();
            socket.serializeAttachment({role, seat});
            announce(this.players());
        }
        return new Response(null, {status: 101, webSocket: client});
    }

    webSocketMessage(socket, data) {
        if (typeof data === 'string' || data.byteLength > maxPacket) return;
        if (socket.deserializeAttachment()) for (const other of this.players(socket)) other.send(data);
    }

    webSocketClose(socket, code) {
        const player = socket.deserializeAttachment();
        if (!player) return;
        // 1006 reports a lost connection: there is nobody left to answer.
        if (code !== 1006) this.dismiss(socket);
        depart(this.players(socket), player.role, code);
    }

    webSocketError(socket) { this.webSocketClose(socket, 1006); }
}

export default {
    fetch(request, env) {
        const url = new URL(request.url);
        if (url.pathname !== '/coop') return env.PLAYER.fetch(request);
        if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
            return new Response(null, {status: 426, headers: {Upgrade: 'websocket'}});
        if (!sameOrigin(request.headers.get('Origin'), url.host)) return new Response(null, {status: 403});
        const entry = readEntry(request.url);
        if (!entry) return new Response(null, {status: 400});
        return env.ROOMS.getByName(entry.code).fetch(request);
    },
};
