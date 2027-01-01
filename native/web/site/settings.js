'use strict';

// VorpalFix is built into the site and applies to every 2011 installation,
// including one that never installed it. The site's copy replaces the player's.
async function withVorpalFix(blobs) {
    const packs = ['pak6_VorpalFix.pk3', 'pak7_VorpalFix_menu.pk3',
        'loc/INT/base_e_VorpalFix.pk3', 'loc/DEU/base_g_VorpalFix.pk3',
        'loc/FRA/base_f_VorpalFix.pk3', 'loc/ESN/base_s_VorpalFix.pk3'];
    const shipped = await Promise.all(packs.map(async path => {
        const response = await fetch('vorpalfix/' + path);
        if (!response.ok) throw Error('This copy of the player is missing VorpalFix.');
        return {name: 'base/' + path, data: await response.blob()};
    }));
    const replaced = new Set(shipped.map(pack => pack.name.toLowerCase()));
    return [...blobs.filter(blob => !replaced.has(blob.name.toLowerCase())), ...shipped];
}

// Language and model choice are needed before the engine mounts its files, so
// read them from the config the game saved in the browser.
function startupArguments(FS, profiles, year, blobs) {
    const path = profiles + '/' + year + '/base/config.cfg';
    const config = FS.analyzePath(path).exists ? FS.readFile(path, {encoding: 'utf8'}) : '';
    const value = name => config.match(new RegExp('^seta ' + name + ' "([^"]*)"', 'm'))?.[1];

    const languages = ['en', 'de', 'fr', 'es'];
    const packs = {de: ['g', 'DEU'], fr: ['f', 'FRA'], es: ['s', 'ESN']};
    let language = languages[value('ui_language')] || 'en';
    const pack = packs[language];
    const installed = pack && blobs.some(({name}) =>
        name === 'base/loc/base_' + pack[0] + '.pk3' ||
        (name.startsWith('base/loc/' + pack[1] + '/') && !name.includes('VorpalFix')));
    if (!installed) language = 'en';

    // One config file for every language, so settings follow the player.
    const args = ['--language', language, '+set', 'config', 'config.cfg'];
    if (value('fs_remasteredModels') === '0') args.push('+set', 'fs_remasteredModels', '0');
    return args;
}
