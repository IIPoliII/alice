'use strict';

// Saved games between sessions, from the launcher. The game keeps them in the
// IndexedDB database that Emscripten's IDBFS mounts at /profiles; this reads and
// writes the same records, under the same lock, while no game is running.
const saveStore = (() => {
    const store = 'FILE_DATA';
    const folder = year => '/profiles/' + year + '/base/save';
    const saveFile = /^[^/\\:]+[.](sav|ssv|spv|tga)$/i;

    const done = request => new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });

    // This page's own requests take turns: the lock is only there to refuse a
    // running game, which never releases it.
    let queue = Promise.resolve();
    function withDatabase(use) {
        const turn = queue.then(() => navigator.locks.request('alice-profiles', {ifAvailable: true}, async lock => {
            if (!lock) throw Error('Quit the game in the other tab first.');
            const open = indexedDB.open('/profiles', 21);
            open.onupgradeneeded = () => {
                const files = open.result.createObjectStore(store);
                files.createIndex('timestamp', 'timestamp', {unique: false});
            };
            const database = await done(open);
            try { return await use(database); }
            finally { database.close(); }
        }));
        queue = turn.catch(() => {});
        return turn;
    }

    // Save folder as the few FS calls exportSaves() needs.
    async function read(year) {
        return withDatabase(async database => {
            const files = database.transaction(store).objectStore(store);
            const range = IDBKeyRange.bound(folder(year) + '/', folder(year) + '/\uffff');
            const [paths, records] = await Promise.all([done(files.getAllKeys(range)), done(files.getAll(range))]);
            const contents = new Map(paths.map((path, i) => [path, records[i].contents]));
            return {
                count: paths.filter(path => /[.]sav$/i.test(path)).length,
                analyzePath: () => ({exists: contents.size > 0}),
                readdir: () => paths.map(path => path.slice(folder(year).length + 1)),
                readFile: path => contents.get(path),
            };
        });
    }

    // Copy save files chosen from disk into the browser. Returns the number of
    // saved games imported, or zero if the player refused to overwrite.
    async function write(year, chosen, confirmReplace) {
        const files = await Promise.all(chosen.filter(file => saveFile.test(file.name)).map(async file => ({
            path: folder(year) + '/' + file.name.toLowerCase(),
            record: {timestamp: new Date(file.lastModified), mode: 0o100666,
                contents: new Uint8Array(await file.arrayBuffer())},
        })));
        const games = files.filter(file => file.path.endsWith('.sav')).length;
        if (!games) throw Error('No saved games here. Pick the “save” folder of your Alice profile.');

        return withDatabase(async database => {
            const existing = await done(database.transaction(store).objectStore(store).getAllKeys());
            const replaced = files.filter(file => file.path.endsWith('.sav') && existing.includes(file.path));
            if (replaced.length && !confirmReplace(replaced.map(file => file.path.split('/').pop()))) return 0;

            const transaction = database.transaction(store, 'readwrite');
            const target = transaction.objectStore(store);
            const parts = folder(year).split('/');
            for (let depth = 3; depth <= parts.length; ++depth) {
                const path = parts.slice(0, depth).join('/');
                if (!existing.includes(path)) target.put({timestamp: new Date(), mode: 0o40755}, path);
            }
            for (const {path, record} of files) target.put(record, path);
            await new Promise((resolve, reject) => {
                transaction.oncomplete = resolve;
                transaction.onabort = () => reject(transaction.error);
            });
            return games;
        });
    }

    async function config(year) {
        return withDatabase(async database => {
            const file = await done(database.transaction(store).objectStore(store)
                .get('/profiles/' + year + '/base/config.cfg'));
            return file ? new TextDecoder().decode(file.contents) : '';
        });
    }

    return {read, write, config};
})();
