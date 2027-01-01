// The browser's co-op menu: host or join, over the Settings screen's artwork.
// Its commands live in native/web/net.c.
namespace {
struct CoopLabels {
    const char *title, *subtitle, *host, *join, *back, *code, *copy, *resume, *fresh, *load, *stop, *type, *enter;
    const char *waiting, *together, *joining, *missing, *full, *lost, *copied, *opening, *joined, *picks, *leave;
};

const CoopLabels &CoopText(int language) {
    static const CoopLabels labels[MAX_LANGUAGES] = {
        {"Co-op", "Play together as two Alices", "Host", "Join", "Back", "Invite code", "Copy link",
         "Play this game", "New game", "Load game", "Stop", "Type or paste the code", "Join",
         "Waiting for your partner", "Your partner is here", "Joining the game",
         "No game with this code", "This game is full", "Connection lost",
         "Link copied", "Opening the game",
         "You joined the game", "The host starts the game", "Leave"},
        {"Koop", "Spielt zusammen als zwei Alices", "Hosten", "Beitreten", "Zur\xfc""ck", "Einladungscode", "Link kopieren",
         "Dieses Spiel", "Neues Spiel", "Spiel laden", "Beenden", "Code eingeben", "Beitreten",
         "Warte auf Mitspieler", "Mitspieler ist da", "Trete bei",
         "Kein Spiel mit diesem Code", "Dieses Spiel ist voll", "Verbindung verloren",
         "Link kopiert", "Spiel wird ge\xf6""ffnet",
         "Ihr seid verbunden", "Der Host startet das Spiel", "Verlassen"},
        {"Co-op", "Jouez ensemble, deux Alice", "H\xe9""berger", "Rejoindre", "Retour", "Code d'invitation", "Copier le lien",
         "Cette partie", "Nouvelle partie", "Charger", "Arr\xeater", "Tapez ou collez le code", "Rejoindre",
         "En attente du partenaire", "Votre partenaire est l\xe0", "Connexion \xe0 la partie",
         "Aucune partie avec ce code", "Cette partie est pleine", "Connexion perdue",
         "Lien copi\xe9", "Ouverture de la partie",
         "Vous \xeates connect\xe9", "L'h\xf4te lance la partie", "Quitter"},
        {"Co-op", "Jugad juntos, dos Alicias", "Crear", "Unirse", "Volver", "C\xf3""digo", "Copiar enlace",
         "Esta partida", "Nueva partida", "Cargar", "Parar", "Escribe o pega el c\xf3""digo", "Unirse",
         "Esperando al compa\xf1""ero", "Tu compa\xf1""ero est\xe1 aqu\xed", "Entrando en la partida",
         "No hay partida con ese c\xf3""digo", "La partida est\xe1 llena", "Conexi\xf3n perdida",
         "Enlace copiado", "Abriendo la partida",
         "Te has unido a la partida", "El anfitri\xf3n inicia la partida", "Salir"},
    };
    return labels[language >= 0 && language < MAX_LANGUAGES ? language : 0];
}

// The Settings screen without its pages: wallpaper, parchment and mirror.
std::string SettingsBackdrop() {
    char *data = NULL;
    const int length = uii.ReadFile("ui/controls.urc", &data, 1);
    if (length <= 0) return std::string();
    const std::string text(data, length);
    uii.FreeFile(data);
    std::string backdrop;
    for (size_t at = text.find("resource"); at != std::string::npos;) {
        const size_t end = text.find('}', at);
        if (end == std::string::npos) break;
        const std::string block = text.substr(at, end + 1 - at);
        if (block.find("groupid") == std::string::npos) backdrop += block + "\n";
        at = text.find("resource", end);
    }
    return backdrop;
}
}

// A line of generated lettering (lettering.inc), optionally lit under the mouse.
static std::string Lettering(const char *style, const char *hover, const std::string &text) {
    return std::string("shader \"ui/lettering/") + style + "/" + text + "\"\n" +
           (hover ? std::string("hovershader \"ui/lettering/") + hover + "/" + text + "\"\n" : "");
}

static const char *const menuSounds = "hoversound sound/ui/loadsave_h.wav\nclicksound sound/ui/loadsave_c.wav\n";

// Painted like its neighbors, on the bare wall left of the candle.
static std::string CoopButton(int language) {
    return "resource Button\n{\nname coop\nrect -6 232 176 44\nfgcolor 1 1 1 1\nbgcolor 0 0 0 0\n"
           "borderstyle NONE\n" + Lettering("steel", "glow", CoopText(language).title) +
           "stuffcommand \"pushmenu coop\"\nordernumber 5\n" + menuSounds + "}\n";
}

static std::string CoopLayout(int language) {
    using std::string;
    const CoopLabels &text = CoopText(language);
    SettingsPane pane;
    const string open = "widgetcommand CoopTitle activategroup ";
    const string still = "fontjustify center center\nnoinput\nallowactivate false\n";
    const auto line = [&](int y, const char *title, const char *extra = "") {
        pane.widget("Label", 62, y, 232, 24, still + extra + "title \"" + title + "\"");
    };
    const auto entry = [&](int y, const char *title, const string &action) {
        pane.widget("Button", 62, y, 232, 29, "fgcolor 1 1 1 1\n" + Lettering("ink", "hover", title) +
                    "stuffcommand \"" + action + "\"\n" + menuSounds);
    };
    const auto status = [&](int y) {
        const char *states[][2] = {{"waiting", text.waiting}, {"together", text.together},
            {"joining", text.joining}, {"missing", text.missing}, {"full", text.full},
            {"lost", text.lost}, {"copied", text.copied}, {"opening", text.opening},
            {"joined", text.picks}};
        string links = "linkcvar coop_status\n";
        for (const auto &state : states) links += string("linkstring ") + state[0] + " \"" + state[1] + "\"\n";
        pane.widget("Label", 62, y, 232, 24, still + links);
    };

    pane.group = "group_main";
    pane.widget("Label", 90, 84, 176, 44, "name CoopTitle\nfgcolor 1 1 1 1\nnoinput\nallowactivate false\n" +
                Lettering("title", NULL, text.title));
    line(128, text.subtitle);
    entry(196, text.host, "coop_host; " + open + "group_host");
    entry(240, text.join, "coop_open_join; " + open + "group_join");
    pane.button(50, 110, text.back, "popmenu");

    pane.group = "group_host";
    line(78, text.code);
    pane.widget("Label", 62, 102, 232, 34, still + "fontscale 1.7\nlinkcvar coop_code");
    entry(142, text.copy, "coop_copy");
    status(174);
    entry(226, text.resume, "coop_resume");
    entry(262, text.fresh, "pushmenu newgame");
    entry(298, text.load, "pushmenu loadsave");
    pane.button(50, 110, text.back, open + "group_main");
    pane.button(184, 116, text.stop, "coop_stop; " + open + "group_main");

    pane.group = "group_join";
    line(92, text.type);
    pane.widget("Field", 118, 126, 120, 26,
                "bgcolor 0.2 0.1 0.05 0.15\nlinkcvar coop_entry\nstuffcommand coop_join");
    pane.widget("Label", 118, 152, 120, 2, "bgcolor 0.24 0.05 0.04 0.8\nnoinput\nallowactivate false"); // writing line
    entry(172, text.enter, "coop_join");
    status(216);
    pane.button(50, 110, text.back, open + "group_main");

    pane.group = "group_guest";
    line(150, text.joined, "fontscale 1.2\n");
    status(184);
    entry(240, text.leave, "coop_stop; " + open + "group_main");
    pane.button(50, 110, text.back, "popmenu");

    const string backdrop = SettingsBackdrop();
    if (backdrop.empty()) return backdrop;
    return "menu \"coop\" 640 480 NONE 0.5\nfadeoverlay 0.5\nbgcolor 0 0 0 1\nborderstyle NONE\n"
           "bgfill 0 0 0 1\nfullscreen 1\nshowcommand \"coop_shown\\n\"\n"
           "showcommand \"widgetcommand alice3d setanim idle_stand_rocktoes\\n\"\nallowactivate true\n" +
           backdrop + pane.layout + "end.\n";
}
