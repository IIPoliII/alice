// The browser's co-op menu: host or join, over the Settings screen's artwork.
// Its commands live in native/web/net.c.
namespace {
struct CoopLabels {
    const char *title, *subtitle, *host, *join, *back, *code, *copy, *resume, *fresh, *load, *stop, *type, *enter;
    const char *waiting, *together, *joining, *missing, *full, *lost, *copied, *opening;
};

const CoopLabels &CoopText(int language) {
    static const CoopLabels labels[MAX_LANGUAGES] = {
        {"Co-op", "Play together as two Alices", "Host", "Join", "Back", "Invite code", "Copy link",
         "Play this game", "New game", "Load game", "Stop", "Type or paste the code", "Join",
         "Waiting for your partner", "Your partner is here", "Joining the game",
         "No game with this code", "This game is full", "Connection lost",
         "Link copied", "Opening the game"},
        {"Koop", "Spielt zusammen als zwei Alices", "Hosten", "Beitreten", "Zurueck", "Einladungscode", "Link kopieren",
         "Dieses Spiel", "Neues Spiel", "Spiel laden", "Beenden", "Code eingeben", "Beitreten",
         "Warte auf Mitspieler", "Mitspieler ist da", "Trete bei",
         "Kein Spiel mit diesem Code", "Dieses Spiel ist voll", "Verbindung verloren",
         "Link kopiert", "Spiel wird geoeffnet"},
        {"Co-op", "Jouez ensemble, deux Alice", "Heberger", "Rejoindre", "Retour", "Code d'invitation", "Copier le lien",
         "Cette partie", "Nouvelle partie", "Charger", "Arreter", "Tapez ou collez le code", "Rejoindre",
         "En attente du partenaire", "Votre partenaire est la", "Connexion a la partie",
         "Aucune partie avec ce code", "Cette partie est pleine", "Connexion perdue",
         "Lien copie", "Ouverture de la partie"},
        {"Co-op", "Jugad juntos, dos Alicias", "Crear", "Unirse", "Volver", "Codigo", "Copiar enlace",
         "Esta partida", "Nueva partida", "Cargar", "Parar", "Escribe o pega el codigo", "Unirse",
         "Esperando al companero", "Tu companero esta aqui", "Entrando en la partida",
         "No hay partida con ese codigo", "La partida esta llena", "Conexion perdida",
         "Enlace copiado", "Abriendo la partida"},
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

static std::string CoopButton(int language) {
    return std::string("resource Button\n{\nname coop\nrect 206 318 150 44\nfgcolor 0.8 0.84 0.92 1\n"
                       "bgcolor 0 0 0 0\nborderstyle NONE\nfont asrafel\nfontscale 2.3\nfontjustify center center\n"
                       "title \"") + CoopText(language).title +
           "\"\nstuffcommand \"pushmenu coop\"\nordernumber 5\n"
           "hoversound sound/ui/loadsave_h.wav\nclicksound sound/ui/loadsave_c.wav\n}\n";
}

static std::string CoopLayout(int language) {
    using std::string;
    const CoopLabels &text = CoopText(language);
    SettingsPane pane;
    const string open = "widgetcommand CoopTitle activategroup ";
    const auto line = [&pane](int y, const char *title, const char *justify) {
        pane.widget("Label", 62, y, 226, 24, string("fontjustify ") + justify +
                    " center\nnoinput\nallowactivate false\ntitle \"" + title + "\"");
    };
    const auto button = [&pane](int y, const char *title, const string &action) {
        pane.button(78, 196, title, action, y);
    };
    const auto status = [&pane, &text](int y) {
        const char *states[][2] = {{"waiting", text.waiting}, {"together", text.together},
            {"joining", text.joining}, {"missing", text.missing}, {"full", text.full},
            {"lost", text.lost}, {"copied", text.copied}, {"opening", text.opening}};
        string links = "linkcvar coop_status\n";
        for (const auto &state : states) links += string("linkstring ") + state[0] + " \"" + state[1] + "\"\n";
        pane.widget("Label", 62, y, 226, 24, "fontjustify center center\nnoinput\nallowactivate false\n" + links);
    };

    pane.group = "group_main";
    pane.widget("Label", 62, 84, 226, 30, string("name CoopTitle\nfontjustify center center\n"
                "noinput\nallowactivate false\ntitle \"") + text.title + "\"");
    line(112, text.subtitle, "center");
    button(170, text.host, "coop_host; " + open + "group_host");
    button(220, text.join, "coop_open_join; " + open + "group_join");
    button(400, text.back, "popmenu");

    pane.group = "group_host";
    line(76, text.code, "center");
    pane.widget("Label", 62, 100, 226, 30, "fontjustify center center\nnoinput\nallowactivate false\nlinkcvar coop_code");
    button(130, text.copy, "coop_copy");
    status(172);
    button(204, text.resume, "coop_resume");
    button(244, text.fresh, "pushmenu newgame");
    button(284, text.load, "pushmenu loadsave");
    button(340, text.stop, "coop_stop; " + open + "group_main");
    button(400, text.back, open + "group_main");

    pane.group = "group_join";
    line(90, text.type, "center");
    pane.widget("Field", 98, 124, 156, 26,
                "bgcolor 0.2 0.1 0.05 0.15\nlinkcvar coop_entry\nstuffcommand coop_join");
    button(170, text.enter, "coop_join");
    status(220);
    button(400, text.back, open + "group_main");

    const string backdrop = SettingsBackdrop();
    if (backdrop.empty()) return backdrop;
    return "menu \"coop\" 640 480 NONE 0.5\nfadeoverlay 0.5\nbgcolor 0 0 0 1\nborderstyle NONE\n"
           "bgfill 0 0 0 1\nfullscreen 1\nshowcommand \"coop_shown\\n\"\n"
           "showcommand \"widgetcommand alice3d setanim idle_stand_rocktoes\\n\"\nallowactivate true\n" +
           backdrop + pane.layout + "end.\n";
}
