// The rules of a co-op room, shared by the Cloudflare relay (coop.js) and the
// local one (tools/coop_server.js). A player is {role, seat, send, close}: one
// host and one guest. The seat is the page's own random id, so a player coming
// back after a network drop takes over their old connection and nobody else can.
export const maxPacket = 65535;

export function readEntry(url) {
    const query = new URL(url).searchParams;
    const role = query.has('host') ? 'host' : 'join';
    const code = query.get(role) || '', seat = query.get('seat') || '';
    return /^[a-z0-9]{6}$/.test(code) && /^[a-f0-9-]{36}$/.test(seat) ? {role, code, seat} : null;
}

// Another website must not open rooms with a visitor's session.
export function sameOrigin(origin, host) {
    return !origin || URL.parse(origin)?.host === host;
}

// Why this player cannot enter, if anything. Returns their old connection to close.
export function admit(players, {role, seat}) {
    const previous = players.find(player => player.role === role);
    if (previous && previous.seat !== seat) return {refusal: 'full'};
    if (role === 'join' && !players.some(player => player.role === 'host')) return {refusal: 'missing'};
    return {previous};
}

export function announce(players) {
    for (const player of players) player.send(players.length > 1 ? 'together' : 'alone');
}

// A host who leaves ends the game. A player who only lost the network is away:
// their seat and their place in the level are kept for a while.
export function depart(others, role, code) {
    const left = code === 1000 || code === 1001;
    for (const player of others) {
        if (left && role === 'host') player.close();
        else player.send(left ? 'alone' : 'away');
    }
}
