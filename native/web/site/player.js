'use strict';
const byId = id => document.getElementById(id);
const files = byId('files');
const choose = byId('choose');
const archive = byId('archive');
const chooseArchive = byId('choose-archive');
const play = byId('play');
const stream = byId('stream');
const remote = byId('remote');
const progress = byId('progress');
const canStream = document.documentElement.hasAttribute('data-stream') && window.crossOriginIsolated;
let canvas = document.querySelector('canvas');
const view = byId('screen');
const sound = byId('sound');
const notice = byId('notice');
const language = byId('language');
const storage = byId('storage');
const recovery = byId('recovery');
const result = byId('recovery-status');
let worker, blobs, ready = false, saving = false, mode = 'loading';
let padState, padActive = false, padDisabled = false;
let freeLook = false, lastPointer;

function message(text) { byId('message').textContent = text; }
function send(type, fields) { worker.postMessage({type, ...fields}); }

if (!('webkitdirectory' in files) || !canvas.transferControlToOffscreen || !window.Worker) {
    choose.disabled = true;
    message('This player needs a desktop browser with folder selection, workers and OffscreenCanvas.');
}

function selection() {
    byId('intro').hidden = !!blobs || canStream;
    byId('selection').hidden = !blobs;
    remote.hidden = !!blobs || !canStream;
    choose.textContent = blobs ? 'Change folder' : 'Choose game folder';
    choose.classList.toggle('primary', !blobs && !canStream);
}
selection();
stream.disabled = chooseArchive.disabled = choose.disabled;
chooseArchive.onclick = () => archive.click();
archive.onchange = () => {
    const file = archive.files[0];
    if (file) selectMedia(() => bundleFiles(file));
    archive.value = '';
};
choose.onclick = () => files.click();
files.onchange = () => {
    if (!files.files.length) return;
    selectMedia(() => mediaFiles(files.files));
    files.value = '';
};

function canDrop() {
    return !choose.disabled && !play.disabled;
}

window.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = canDrop() ? 'copy' : 'none';
    document.body.classList.toggle('dragging', canDrop());
});
window.addEventListener('dragleave', event => {
    if (!event.relatedTarget) document.body.classList.remove('dragging');
});
window.addEventListener('drop', event => {
    document.body.classList.remove('dragging');
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (canDrop()) selectMedia(() => droppedMedia(event.dataTransfer.items));
});

async function selectMedia(read) {
    stream.disabled = chooseArchive.disabled = choose.disabled = play.disabled = true;
    message('Reading game files…');
    try {
        blobs = await read();
        const names = new Set(blobs.map(blob => blob.name));
        byId('edition').textContent = names.has('base/alice-web-v2.txt') ? '2011 release · Compact English bundle' :
            names.has('base/alice-web-v1.txt') ? '2011 release · English web bundle' :
            names.has('base/pak5_mod.pk3') ? '2011 release' : '2000 release';
        edition = names.has('base/pak5_mod.pk3') ? '2011' : '2000';
        await showSaves().catch(() => {});
        await showLanguages().catch(() => {});
        message('');
    } catch (error) {
        blobs = null;
        message(error.message);
    }
    stream.disabled = chooseArchive.disabled = choose.disabled = play.disabled = false;
    selection();
    if (blobs) play.focus();
}

// The audio device belongs to the page. Queue the worker's stereo PCM on a
// continuous clock, leaving a little headroom for irregular animation frames.
let audio, gain, scheduled = 0;
function openAudio() {
    try {
        audio = new AudioContext();
        gain = audio.createGain();
        gain.connect(audio.destination);
        audio.resume();
    } catch {
        sound.textContent = 'Audio unavailable';
        sound.disabled = true;
    }
}

function mix(samples) {
    if (!gain || audio.state !== 'running' || document.hidden) return;
    const now = audio.currentTime;
    if (scheduled > now + 0.25) return;
    const buffer = audio.createBuffer(2, samples.length / 2, 48000);
    const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
    for (let i = 0; i < left.length; ++i) {
        left[i] = samples[2*i] / 32768;
        right[i] = samples[2*i + 1] / 32768;
    }
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    if (scheduled <= now) scheduled = now + 0.06;
    source.start(scheduled);
    scheduled += buffer.duration;
}

sound.onclick = () => {
    audio.resume();
    gain.gain.value = gain.gain.value ? 0 : 1;
    sound.textContent = gain.gain.value ? 'Mute' : 'Unmute';
    canvas.focus();
};

// Saved games can be brought in and taken out before playing.
const importSaves = byId('import-saves');
const downloadButton = byId('download-saves');
const saveFiles = byId('save-files');
let edition = '2011';

async function showSaves() {
    const saves = await saveStore.read(edition);
    byId('save-count').textContent = saves.count === 1 ? '1 saved game' : saves.count + ' saved games';
    downloadButton.disabled = !saves.count;
}
// The languages this installation has, on the one the game last used.
async function showLanguages() {
    const names = blobs.map(blob => blob.name);
    for (const option of language.options) option.disabled = !hasLanguage(option.value, names);
    language.value = savedLanguage(await saveStore.config(edition));
    if (language.selectedOptions[0]?.disabled !== false) language.value = 'en';
    byId('locale').hidden = ![...language.options].some(option => option.value !== 'en' && !option.disabled);
}
async function savesAction(action) {
    try {
        await action();
        await showSaves();
    } catch (error) { message(error.message); }
}
importSaves.onclick = () => saveFiles.click();
saveFiles.onchange = () => {
    const chosen = Array.from(saveFiles.files);
    saveFiles.value = '';
    savesAction(async () => {
        const count = await saveStore.write(edition, chosen,
            names => confirm('Replace these saved games with the ones from disk?\n' + names.join('\n')));
        if (count) message('Imported ' + count + (count === 1 ? ' saved game.' : ' saved games.'));
    });
};
downloadButton.onclick = () => savesAction(async () => {
    downloadSaves({year: edition, file: exportSaves(await saveStore.read(edition), edition)});
});
savesAction(async () => {});

function finish(error) {
    heldKeys.clear();
    heldButtons.clear();
    ready = false;
    saving = false;
    worker?.terminate();
    if (audio && audio.state !== 'closed') audio.close();
    if (!error) return location.reload();
    if (document.pointerLockElement) document.exitPointerLock();
    if (document.fullscreenElement) document.exitFullscreen();
    byId('player').hidden = true;
    recovery.hidden = true;
    byId('launcher').hidden = false;
    byId('selection').hidden = true;
    byId('intro').hidden = true;
    remote.hidden = true;
    message(error);
    choose.disabled = false;
    chooseArchive.hidden = true;
    choose.textContent = 'Back to game selection';
    choose.onclick = () => location.reload();
    choose.focus();
}

function recoveryBusy(busy) {
    for (const button of recovery.querySelectorAll('button')) button.disabled = busy;
}

function recover() {
    ready = false;
    saving = true;
    if (document.pointerLockElement) document.exitPointerLock();
    if (document.fullscreenElement) document.exitFullscreen();
    if (audio && audio.state !== 'closed') audio.close();
    byId('player').hidden = true;
    result.textContent = recovery.hidden ? '' : 'Still unable to save. Keep this tab open.';
    recovery.hidden = false;
    recoveryBusy(false);
    byId('retry-quit').focus();
}

byId('retry').onclick = () => {
    canvas.focus();
    send('retry');
};
byId('retry-quit').onclick = () => {
    recoveryBusy(true);
    result.textContent = 'Saving…';
    send('retry');
};
byId('export').onclick = () => {
    recoveryBusy(true);
    result.textContent = 'Preparing download…';
    send('export');
};
byId('discard').onclick = () => {
    if (confirm('Quit without saving? Changes since the last successful save will be lost.')) finish();
};

function downloadSaves({file, year, error}) {
    recoveryBusy(false);
    if (error) {
        result.textContent = error;
        return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = 'Alice-' + year + '-saves.zip';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    result.textContent = 'Check your downloads before leaving this page.';
}

function showMode(next) {
    if (next === 'play') played = true;
    // After the logos or a movie, a guest returns to the lobby.
    const lobby = next === 'menu' && mode === 'idle' && partner && !hosting && !played;
    mode = next;
    view.dataset.mode = mode;
    if (lobby) showLobby();
    const locked = document.pointerLockElement === canvas;
    // A scene keeps the mouse, so play resumes after it without another click.
    if (locked && mode === 'menu') document.exitPointerLock();
    if (locked || mode !== 'play') {
        freeLook = false;
        lastPointer = null;
    }
    view.toggleAttribute('data-captured', document.pointerLockElement === canvas || freeLook);
    notice.hidden = mode !== 'play' || locked || padActive;
    notice.textContent = freeLook ? 'Mouse capture unavailable · Move inside the game to look · Esc to pause'
                                  : 'Click to capture the mouse · Esc to release';
}

function gamepad() {
    if (!ready || padDisabled || !navigator.getGamepads) return;
    let pads;
    try { pads = navigator.getGamepads(); }
    catch { return; } // A browser policy may block the Gamepad API.
    const pad = Array.from(pads).find(p => p?.connected && p.mapping === 'standard' &&
        p.buttons.length >= 16 && p.axes.length >= 4);
    if (pad) {
        const axis = v => Math.round(v * (v < 0 ? 32768 : 32767));
        const trigger = i => Math.round(pad.buttons[i].value * 65535) - 32768;
        const buttons = pad.buttons.reduce((mask, b, i) =>
            i < 17 && b.pressed ? mask | (1 << i) : mask, 0);
        const values = [buttons, ...pad.axes.slice(0, 4).map(axis), trigger(6), trigger(7)];
        if (!padState || values.some((v, i) => v !== padState[i])) {
            send('pad', {values});
            padState = values;
            if (!padActive && (buttons || pad.axes.some(v => Math.abs(v) > 0.2))) {
                padActive = true;
                notice.hidden = true;
            }
        }
    } else if (padState) {
        send('pad', {values: [-1]});
        padState = null;
        padActive = false;
        showMode(mode);
    }
    requestAnimationFrame(gamepad);
}

// Two players. The in-game Co-op menu sends these actions; the page owns the
// connection to the relay (tools/coop_server.js), the invite link and clipboard.
// A link with ?join=code joins as soon as the game is up.
const invited = new URLSearchParams(location.search).get('join');
let partner, code = '', hosting = false, together = false, keepAlive, rejoinTimer;
// Tells the relay that a returning player is the same one.
const seat = crypto.randomUUID();
const rejoinTime = 90000;
// The guest has been in the game, past the lobby.
let played = false, lobbyTimer;

function command(text) { send('command', {text}); }
function coopStatus(status) { command('set coop_status "' + status + '"'); }
function readCode(text) { return text.match(/(?:[?&]join=|^\s*)([a-z0-9]{6})(?![a-z0-9])/i)?.[1].toLowerCase(); }

// The last codes used, so that either player can come back to the same game.
function rememberedCode(role) {
    try { return readCode(localStorage.getItem('alice-coop-' + role) || ''); } catch { return undefined; }
}
function rememberCode(role, room) {
    try { localStorage.setItem('alice-coop-' + role, room); } catch { /* storage is off: nothing to come back to */ }
}

// Where a guest waits until the host starts a game. The engine opens its main
// menu by itself after an intro or a disconnection: come after it.
function showLobby() {
    clearTimeout(lobbyTimer);
    lobbyTimer = setTimeout(() => {
        if (partner && !hosting && !played && mode === 'menu') command('forcemenu main; pushmenu coop');
    }, 500);
}

function leaveRoom() {
    const socket = partner;
    partner = null;
    hosting = together = played = false;
    code = '';
    clearInterval(keepAlive);
    clearTimeout(rejoinTimer);
    socket?.close(1000);
    send('online', {online: false});
    command('set coop_code ""; set coop_joined 0');
}
function endRoom(reason) {
    if (together) command(hosting ? 'coop_partner_left' : 'disconnect; forcemenu main');
    leaveRoom();
    coopStatus(reason);
    if (reason === 'missing') command('widgetcommand CoopTitle activategroup group_join');
}

function enterRoom(role, room) {
    leaveRoom();
    code = room;
    hosting = role === 'host';
    rememberCode(role, room);
    send('online', {online: true});
    keepAlive = setInterval(() => {
        if (partner?.readyState === WebSocket.OPEN) partner.send('ping');
    }, 30000);
    openRoom(0);
}

function dropPartner() {
    if (together) command('coop_partner_left');
    together = false;
    coopStatus('waiting');
}

// A dropped connection is retried until the deadline. Both games keep their
// place in the level meanwhile and carry on when the packets flow again.
function openRoom(deadline) {
    const url = new URL('coop', location.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = new URLSearchParams({[hosting ? 'host' : 'join']: code, seat});
    const socket = partner = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    let admitted = false, refusal = 'lost', settled = false;
    // Try again or give up, once: a refusal comes before the connection closes.
    const settle = () => {
        if (settled || socket !== partner) return;
        settled = true;
        if (hosting && refusal === 'full' && !together) return openNewRoom();
        if (Date.now() > deadline || refusal === 'full') return endRoom(refusal);
        setTimeout(() => { if (socket === partner) openRoom(deadline); }, 1000);
    };
    socket.onmessage = ({data}) => {
        if (socket !== partner) return;
        if (typeof data !== 'string') return send('net', {packet: new Uint8Array(data)});
        if (data === 'missing' || data === 'full') {
            refusal = data;
            settle();
        } else if (data === 'together') {
            clearTimeout(rejoinTimer);
            coopStatus(hosting ? 'together' : 'joined');
            if (!hosting && !together) {
                command('set coop_joined 1; connect partner');
                showLobby();
            }
            admitted = together = true;
        } else if (data === 'away' || data === 'alone') {
            // A host back from a drop may be first: the guest lost the same relay.
            const expected = together && (data === 'away' || !admitted);
            admitted = true;
            clearTimeout(rejoinTimer);
            if (!expected) return dropPartner();
            coopStatus('waiting');
            rejoinTimer = setTimeout(hosting ? dropPartner : () => endRoom('lost'), rejoinTime);
        }
    };
    socket.onclose = ({code: reason}) => {
        if (admitted) deadline = Date.now() + rejoinTime;
        // The relay closes normally only when the host has left. Wait for them
        // in the lobby: reloading their page brings them back with this code.
        if (admitted && reason === 1000 && !hosting) {
            deadline = Date.now() + 10 * 60000;
            together = played = false;
            command('set coop_joined 1; disconnect');
            coopStatus('waiting');
            showLobby();
        }
        settle();
    };
}

function openNewRoom() {
    const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
    openRoomAs(Array.from(crypto.getRandomValues(new Uint8Array(6)), n => letters[n % letters.length]).join(''));
}
function openRoomAs(room) {
    enterRoom('host', room);
    command('set coop_code "' + code.toUpperCase() + '"');
}

async function coopAction({action, code: typed}) {
    switch (action) {
    case 'host':
        if (!hosting) {
            const room = rememberedCode('host');
            if (room) openRoomAs(room);
            else openNewRoom();
        }
        break;
    case 'copy':
        try {
            await navigator.clipboard.writeText(location.origin + '/?join=' + code);
            coopStatus('copied');
        } catch { prompt('Invite link', location.origin + '/?join=' + code); }
        break;
    case 'join': {
        const room = readCode(typed);
        if (room) enterRoom('join', room);
        else coopStatus('missing');
        break;
    }
    case 'leave':
        if (together && !hosting) command('disconnect; forcemenu main');
        leaveRoom();
        coopStatus('');
        break;
    case 'relaunch':
    case 'relaunch-game':
        relaunch = {resume: action === 'relaunch-game'};
        break;
    }
}
// Ctrl+V anywhere in the menus fills in the invite code.
window.addEventListener('paste', event => {
    const room = ready && mode === 'menu' && readCode(event.clipboardData.getData('text'));
    if (room) command('set coop_entry "' + room.toUpperCase() + '"');
});

function receive({data}) {
    switch (data.type) {
    case 'progress':
        progress.hidden = false;
        progress.max = data.total;
        progress.value = data.loaded;
        message('Loading menu · ' + Math.round(100 * data.loaded / data.total) + '%');
        break;
    case 'buffering': byId('buffering').hidden = !data.busy; break;
    case 'ready':
        ready = true;
        send('resize', pictureSize());
        byId('launcher').hidden = true;
        byId('player').hidden = false;
        canvas.focus();
        requestAnimationFrame(gamepad);
        if (rememberedCode('join')) command('set coop_entry "' + rememberedCode('join').toUpperCase() + '"');
        if (invited && !relaunch) coopAction({action: 'join', code: invited});
        relaunch = null;
        break;
    case 'net':
        // Old positions are worthless: on a slow line, skip packets instead of queueing them.
        if (partner?.readyState === WebSocket.OPEN && partner.bufferedAmount < 65536) partner.send(data.packet);
        break;
    case 'coop': coopAction(data); break;
    case 'size': canvas.style.setProperty('--ratio', data.width / data.height); break;
    case 'mode': showMode(data.mode); break;
    case 'no-pad':
        padDisabled = true;
        padActive = false;
        showMode(mode);
        console.warn('Gamepad input is unavailable.');
        break;
    case 'audio': mix(data.samples); break;
    case 'storage':
        saving = !!(data.busy || data.failed);
        byId('retry').hidden = !data.failed;
        storage.textContent = data.message;
        break;
    case 'recovery': recover(); break;
    case 'export': downloadSaves(data); break;
    case 'error': finish(data.message); break;
    case 'quit': relaunch ? restart() : finish(); break;
    }
}

let media, relaunch = null;
// Render at the exact size of the picture on screen, from the menus' own 4:3
// shape to any wider one.
function pictureSize() {
    const sharpness = Math.min(window.devicePixelRatio, 4096 / innerWidth, 4096 / innerHeight);
    const width = Math.max(640, Math.round(innerWidth * sharpness));
    return {width, height: Math.max(360, Math.round(Math.min(innerHeight * sharpness, width * 3 / 4)))};
}
let resizing;
window.addEventListener('resize', () => {
    clearTimeout(resizing);
    resizing = setTimeout(() => { if (ready) send('resize', pictureSize()); }, 150);
});

function startWorker(options) {
    worker = new Worker('worker.js');
    worker.onmessage = receive;
    worker.onerror = event => finish(event.message || 'Could not load the game worker.');
    const surface = canvas.transferControlToOffscreen();
    worker.postMessage({type: 'start', canvas: surface, size: pictureSize(), ...media, ...options}, [surface]);
}

// Settings that choose the game's files need a fresh engine, on a fresh canvas.
function restart() {
    releaseInput();
    ready = saving = false;
    leaveRoom();
    worker.terminate();
    const fresh = canvas.cloneNode();
    canvas.replaceWith(fresh);
    canvas = fresh;
    listenToCanvas();
    try { startWorker({relaunch}); }
    catch (error) { finish(error.message); }
}

play.onclick = stream.onclick = () => {
    const streaming = !blobs && canStream;
    if (!streaming && !blobs) return;
    play.disabled = stream.disabled = chooseArchive.disabled = choose.disabled = language.disabled = true;
    message(streaming ? 'Connecting…' : 'Opening game files…');
    // Ask the browser not to evict saved games when disk space runs low.
    navigator.storage?.persist?.().catch(() => {});
    openAudio();
    media = {blobs, streaming, guest: !!invited};
    try { startWorker({language: streaming ? 'en' : language.value}); }
    catch (error) { finish(error.message); }
    blobs = null;
};
byId('quit').onclick = () => {
    byId('quit').disabled = true;
    saving = true;
    send('quit');
};
window.addEventListener('beforeunload', event => {
    if (saving) {
        event.preventDefault();
        event.returnValue = true;
    }
});

async function fullscreen() {
    canvas.focus();
    if (document.fullscreenElement) {
        leavingFullscreen = true;
        await document.exitFullscreen();
    }
    else {
        await view.requestFullscreen();
        // Give Escape to the game, which skips scenes and pauses with it.
        // Holding it still leaves full screen. Other browsers keep the key.
        await navigator.keyboard?.lock?.(['Escape']).catch(() => {});
    }
}
byId('fullscreen').hidden = !document.fullscreenEnabled;
byId('fullscreen').onclick = fullscreen;

const keys = {
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
    Enter: 'Return', NumpadEnter: 'Keypad Enter', PageUp: 'PageUp', PageDown: 'PageDown',
    ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl',
    ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt',
    Backquote: '\x60', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
    Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
};
// Key-up can arrive with a shortcut modifier held or after a footer
// button took focus. Only the initial press belongs to the focused canvas.
const heldKeys = new Map();
const heldButtons = new Set();

function releaseKey(code) {
    const name = heldKeys.get(code);
    if (!name) return;
    heldKeys.delete(code);
    send('key', {name, down: false});
}
function releaseInput() {
    for (const code of heldKeys.keys()) releaseKey(code);
    for (const button of heldButtons) send('button', {button, down: false});
    heldButtons.clear();
    lastPointer = null;
}
function keyboard(event) {
    if (!ready) return;
    if (event.type === 'keyup') {
        releaseKey(event.code);
        return;
    }
    if (document.activeElement !== canvas) return;
    if (event.code === 'F11' || (event.code === 'Enter' && (event.altKey || event.metaKey))) {
        event.preventDefault();
        if (!event.repeat && document.fullscreenEnabled) fullscreen();
        return;
    }
    if (event.metaKey) {
        // macOS can suppress the release of a key held through Command.
        releaseInput();
        return;
    }
    // Leave Ctrl+V to the browser: it becomes the paste event above.
    if (!(event.ctrlKey && event.code === 'KeyV')) event.preventDefault();
    if (event.repeat && !heldKeys.has(event.code)) return;
    const name = keys[event.code] || event.code.replace(/^(Key|Digit)/, '');
    heldKeys.set(event.code, name);
    const text = event.key.length === 1 && !event.ctrlKey && !event.altKey ? event.key.charCodeAt(0) : 0;
    send('key', {name, down: true, repeat: event.repeat, text});
}
window.addEventListener('keydown', keyboard);
window.addEventListener('keyup', keyboard);
function updateFocus(event) {
    if (!ready) return;
    const focus = event.type !== 'blur' && !document.hidden && document.hasFocus();
    if (!focus) releaseInput();
    send('focus', {focus});
}
window.addEventListener('blur', updateFocus);
window.addEventListener('focus', updateFocus);
document.addEventListener('visibilitychange', updateFocus);

function move(event) {
    if (document.pointerLockElement === canvas) {
        send('motion', {relative: true, x: event.movementX, y: event.movementY});
    } else if (freeLook) {
        if (lastPointer) {
            const x = event.clientX - lastPointer.x, y = event.clientY - lastPointer.y;
            if (x || y) {
                notice.hidden = true;
                send('motion', {relative: true, x, y});
            }
        }
        lastPointer = {x: event.clientX, y: event.clientY};
    } else if (mode === 'menu') {
        const rect = canvas.getBoundingClientRect();
        send('motion', {relative: false, x: (event.clientX - rect.left) / rect.width,
                        y: (event.clientY - rect.top) / rect.height});
    }
}
function listenToCanvas() {
    canvas.addEventListener('blur', releaseInput);
    canvas.oncontextmenu = event => event.preventDefault();
    canvas.onwheel = event => {
        event.preventDefault();
        send('wheel', {y: -event.deltaY / (event.deltaMode === 0 ? 100 : 1)});
    };
    canvas.onmousemove = move;
    canvas.onmouseleave = () => { lastPointer = null; };
    canvas.onmousedown = event => {
        event.preventDefault();
        canvas.focus();
        padActive = false;
        if (mode === 'play' && !freeLook && !document.pointerLockElement) {
            if (!canvas.requestPointerLock) return captureError();
            canvas.requestPointerLock()?.catch(captureError);
            return;
        }
        move(event);
        heldButtons.add(event.button + 1);
        send('button', {button: event.button + 1, down: true});
    };
}
listenToCanvas();
window.addEventListener('mouseup', event => {
    if (heldButtons.delete(event.button + 1)) send('button', {button: event.button + 1, down: false});
});
document.addEventListener('pointerlockchange', () => {
    if (!ready) return;
    // Browsers consume Escape when releasing pointer lock. Forward one
    // press to open the pause menu unless the game already opened it.
    if (!document.pointerLockElement) releaseInput();
    if (!document.pointerLockElement && mode === 'play') pressEscape();
    if (!document.pointerLockElement && mode === 'idle') skipScene();
    showMode(mode);
});
function pressEscape() {
    send('key', {name: 'Escape', down: true});
    send('key', {name: 'Escape', down: false});
}
// The browser kept this Escape for itself. Switching to another window ends
// capture too, and must not skip anything.
function skipScene() {
    setTimeout(() => { if (ready && mode === 'idle' && document.hasFocus()) pressEscape(); }, 50);
}
let leavingFullscreen = false;
document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) return;
    if (!leavingFullscreen && !document.pointerLockElement && mode === 'idle') skipScene();
    leavingFullscreen = false;
});
function captureError() {
    // Keep movement and clicks usable when pointer lock is denied. Try
    // capture again on the next click after resuming from the menu.
    if (!ready || mode !== 'play' || document.pointerLockElement) return;
    freeLook = true;
    showMode(mode);
}
document.addEventListener('pointerlockerror', captureError);
