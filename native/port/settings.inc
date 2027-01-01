// Adapt the active retail Settings layout for the browser. Keep its artwork,
// pointer scaling, menu focus, Apply / Cancel and Escape behavior, and add the
// pages below. With VorpalFix's layout, its fifth head zone opens the port's page.
namespace {
// Retail navigation walks a dense, one-based sequence over *all* pages and
// skips disabled groups. The disc only numbers its binding list. The 2011
// PC layouts already number all the main categories and most controls.
void CompleteSettingsOrder(UIWidgetContainer *container) {
    std::vector<UIWidget *> controls;
    int last = 0;
    for (auto *item = container->getFirstChild(); item; item = item->getNextSibling()) {
        const char *kind = item->getClassname();
        if (item->m_orderNumber > last) last = item->m_orderNumber;
        if (item->m_orderNumber || !strcmp(kind, "UIButton") ||
            !strcmp(kind, "UISlider") || !strcmp(kind, "UIList") ||
            !strcmp(kind, "UICheckBox")) {
            controls.push_back(item);
        }
    }
    // The bottom edges of the four overlapping head buttons follow the
    // 2011 order. On a row of buttons, visit the leftmost one first.
    std::stable_sort(controls.begin(), controls.end(), [](UIWidget *a, UIWidget *b) {
        // A group change starts the scan after its opening button.
        if (a->m_groupId != b->m_groupId) {
            if (a->m_groupId == "group_main") return true;
            if (b->m_groupId == "group_main") return false;
            return strcmp(a->m_groupId.c_str(), b->m_groupId.c_str()) < 0;
        }
        UIRect2D r = a->getFrame(), s = b->getFrame();
        float y = r.pos.y + r.size.height, z = s.pos.y + s.size.height;
        return y == z ? r.pos.x < s.pos.x : y < z;
    });
    const bool sparse = last <= 1;
    if (sparse) last = 0;
    for (auto *item : controls) {
        if (!sparse && item->m_orderNumber) continue;
        item->m_orderNumber = ++last;
        // The illustrated disc categories and both Back buttons opt out of
        // activation in the mouse layouts. A numbered row must accept focus.
        item->AllowActivate(true);
    }
}

struct SettingsPane {
    typedef std::string string;
    string layout, group;

    void widget(const char *type, int x, int y, int width, int height,
                const string &attributes) {
        char rect[80];
        snprintf(rect, sizeof(rect), "rect %d %d %d %d", x, y, width, height);
        layout += string("resource ") + type + "\n{\nname Default\n" + rect +
                  "\nfgcolor 0.199 0.043 0.043 1\nbgcolor 0 0 0 0\nborderstyle NONE\n"
                  "font asrafel\ngroupid " + group + "\nfadein 0.5\n" + attributes + "\n}\n";
    }

    void button(int x, int width, const char *title, const string &action, int y = 400, int height = 35) {
        widget("Button", x, y, width, height,
               string("shader ui/buttons/apply\nhovershader ui/buttons/apply_hover\n"
                      "fontjustify center center\nfontpos ") + (width > 150 ? "57" : "37") + " 8\ntitle \"" + title +
               "\"\nstuffcommand \"" + action + "\\n\"");
    }
    // Start filling a page and give it its Apply / Cancel pair.
    void page(const char *name, const char *apply, const char *cancel) {
        const string back = "; widgetcommand TitleBar activategroup group_main";
        group = name;
        button(50, 110, apply, "ui_setcvars " + group + "; apply_restart" + back);
        button(184, 116, cancel, "ui_restorecvars " + group + back);
    }
    // A button of the main settings screen that opens a page.
    void opener(const char *name, int x, const char *title) {
        group = "group_main";
        button(x, 126, title, string("widgetcommand TitleBar activategroup ") + name);
    }

    void label(int y, const char *title) {
        widget("Label", 68, y, 220, 22,
               string("fontjustify left center\nnoinput\nallowactivate false\ntitle \"") + title + "\"");
    }
    void list(int y, const char *title, const char *cvar, const string &items) {
        label(y, title);
        widget("List", 88, y + 17, 200, 20,
               string("fontjustify center top\nlinkcvar ") + cvar + "\n" + items);
    }
    void check(int y, const char *title, const char *cvar) {
        label(y, title);
        widget("CheckBox", 260, y, 16, 16,
               string("fgcolor 1 1 1 1\nchecked_shader ui/control/checkbox_checked\n"
                      "unchecked_shader ui/control/checkbox_unchecked\nlinkcvar ") + cvar);
    }
    // One-line rows, for the page that holds every port option.
    void choice(int y, const char *title, const char *cvar, const string &items) {
        label(y, title);
        widget("List", 206, y + 1, 86, 20,
               string("fontjustify center top\nlinkcvar ") + cvar + "\n" + items);
    }
    void slider(int y, const char *title, const char *cvar, const char *range) {
        label(y, title);
        widget("Slider", 88, y + 16, 200, 16, string("linkcvar ") + cvar + "\n" + range);
    }
};

void Replace(std::string &text, const std::string &from, const std::string &to) {
    for (size_t at = 0; (at = text.find(from, at)) != std::string::npos; at += to.size())
        text.replace(at, from.size(), to);
}
}

// The retail or VorpalFix layout, with its Video page and fifth head zone sent
// to the port's pages. Their original widgets stay in groups nothing activates.
static std::string SettingsLayout(const char *name, bool &headZone) {
    char *data = NULL;
    const int length = uii.ReadFile(name, &data, 1);
    if (length <= 0) return std::string();
    std::string text(data, length);
    uii.FreeFile(data);
    headZone = text.find("activategroup group_vf") != std::string::npos;
    Replace(text, "activategroup group_vf", "activategroup group_native");
    Replace(text, "activategroup group_video", "activategroup group_display");
    // VorpalFix fills this list from its DLL. Left alone, its single 60 fps
    // entry overwrites the saved limit as soon as the page opens.
    Replace(text, "\"com_maxfps\"", "\"vf_maxfps\"");
    Replace(text, "ui_setcvars group_game;", "ui_setcvars group_game; apply_restart;");
    return text;
}

static std::string NativeSettings(int language, bool headZone) {
    struct Labels {
        const char *more, *pad, *apply, *cancel, *off, *on;
        const char *fps, *smoothing, *sync, *letterbox, *hud, *logos, *title, *cursor;
        const char *prompts, *icons, *swap, *look, *invert, *deadzone, *gyro, *motion, *calibrate;
        const char *language, *models, *samples, *scaling, *anisotropy;
        const char *brightness, *detail, *detailTextures;
    };
    static const Labels labels[MAX_LANGUAGES] = {
        {"Advanced", "Gamepad", "Apply", "Cancel", "Off", "On",
         "Frame limit", "Camera smoothing", "Vertical sync", "Letterbox",
         "Console HUD", "Studio logos", "Console title", "Scale cursor",
         "Show prompts", "Button icons", "Swap A/B and X/Y", "Look speed",
         "Invert stick Y", "Stick dead zone", "Gyro aiming", "Gyro speed", "Calibrate gyro",
         "Language", "New models", "MSAA", "Supersampling", "Anisotropic filter",
         "Brightness", "Texture detail", "Detail textures"},
        {"Erweitert", "Gamepad", "OK", "Abbruch", "Aus", "An",
         "FPS-Limit", "Kameraglaettung", "VSync", "Kinobalken",
         "Konsolen-HUD", "Studio-Logos", "Konsolentitel", "Zeiger skalieren",
         "Tastenhinweise", "Tastensymbole", "A/B, X/Y tauschen", "Blicktempo",
         "Stick-Y umkehren", "Stick-Totzone", "Gyro-Zielen", "Gyro-Tempo", "Gyro kalibrieren",
         "Sprache", "Neue Modelle", "MSAA", "Supersampling", "Anisotroper Filter",
         "Helligkeit", "Texturdetails", "Detailtexturen"},
        {"Avance", "Manette", "Valider", "Annuler", "Non", "Oui",
         "Limite IPS", "Lissage camera", "Synchro verticale", "Bandes noires",
         "ATH console", "Logos studios", "Titre console", "Ajuster curseur",
         "Aide manette", "Icones touches", "Inverser A/B, X/Y", "Vitesse de vue",
         "Inverser axe Y", "Zone morte", "Visee gyro", "Vitesse gyro", "Calibrer gyro",
         "Langue", "Nouveaux modeles", "MSAA", "Surechantillonnage", "Filtre anisotrope",
         "Luminosite", "Detail des textures", "Textures de detail"},
        {"Avanzado", "Mando", "Aceptar", "Cancelar", "No", "Si",
         "Limite de FPS", "Suavizar camara", "Sinc. vertical", "Barras negras",
         "HUD de consola", "Logos de inicio", "Titulo consola", "Escalar cursor",
         "Ayuda del mando", "Iconos de botones", "Cambiar A/B, X/Y", "Velocidad de vista",
         "Invertir eje Y", "Zona muerta", "Apuntar con giro", "Velocidad de giro", "Calibrar giro",
         "Idioma", "Modelos nuevos", "MSAA", "Supermuestreo", "Anisotropia",
         "Brillo", "Detalle de texturas", "Texturas de detalle"},
    };
    const Labels &text = labels[language >= 0 && language < MAX_LANGUAGES ? language : 0];
    SettingsPane pane;
    using std::string;
    // Language joins the original game options, in the gap below Always Run.
    pane.group = "group_game";
    pane.choice(238, text.language, "ui_language",
         "additem 0 English\nadditem 1 Deutsch\nadditem 2 Francais\nadditem 3 Espanol");
    if (!headZone) pane.opener("group_native", 46, text.more);
    pane.page("group_native", text.apply, text.cancel);
    const string onOff = string("additem 0 ") + text.off + "\nadditem 1 " + text.on;
    int y = 72;
    const auto row = [&y]() { const int top = y; y += 22; return top; };
    if (uii.ReadFile("vorpalfix.txt", NULL, 1) > 0 || headZone)
        pane.choice(row(), text.models, "fs_remasteredModels", onOff);
    pane.choice(row(), text.samples, "r_multisamples", string("additem 0 ") + text.off +
         "\nadditem 2 2x\nadditem 4 4x\nadditem 8 8x");
    pane.choice(row(), text.scaling, "r_ssaa", string("additem 1 ") + text.off +
         "\nadditem 1.25 1.25x\nadditem 1.5 1.5x\nadditem 2 2x");
    pane.choice(row(), text.anisotropy, "r_ext_max_anisotropy", string("additem 0 ") + text.off +
         "\nadditem 2 2x\nadditem 4 4x\nadditem 8 8x\nadditem 16 16x");
    pane.choice(row(), text.fps, "com_maxfps", string("additem 0 ") + text.off +
         "\nadditem 30 30\nadditem 60 60\nadditem 75 75\nadditem 85 85\nadditem 90 90"
         "\nadditem 120 120\nadditem 144 144\nadditem 165 165\nadditem 240 240");
    // The client stores how much of the *new* position to use at 30 Hz.
    pane.choice(row(), text.smoothing, "cg_camerascale",
         "additem 0.1 0.9\nadditem 0.2 0.8\nadditem 0.315 0.685\nadditem 0.5 0.5\nadditem 1 0");
    pane.check(row(), text.sync, "r_swapInterval");
    pane.check(row(), text.letterbox, "cg_letterbox");
    pane.check(row(), text.hud, "ui_consoleHUD");
    pane.check(row(), text.logos, "ui_originalIntro");
    if (uii.ReadFile("title_bg.tga", NULL, 1) > 0)
        pane.check(row(), text.title, "ui_consoleTitle");
    pane.check(row(), text.cursor, "ui_scaleCursor");

    // Only what means something in a browser: no resolution, colour or texture
    // depth, or fullscreen checkbox (the page has its own fullscreen button).
    pane.page("group_display", text.apply, text.cancel);
    pane.slider(120, text.brightness, "r_gamma", "slidertype float\nsetrange .5 1.5\nstepsize .05");
    pane.slider(180, text.detail, "r_picmip", "slidertype integer\nsetrange 3 0\nstepsize -1");
    pane.check(250, text.detailTextures, "r_detailtextures");

    pane.opener("group_gamepad", headZone ? 112 : 179, text.pad);
    pane.page("group_gamepad", text.apply, text.cancel);
    const char *speed = "additem 0.25 0.25x\nadditem 0.5 0.5x\nadditem 0.75 0.75x\n"
                        "additem 1 1x\nadditem 1.25 1.25x\nadditem 1.5 1.5x\n"
                        "additem 2 2x\nadditem 3 3x\nadditem 4 4x";
    const string toggle = string("additem -1 Auto\nadditem 0 ") + text.off + "\nadditem 1 " + text.on;
    pane.check(73, text.prompts, "joy_prompts");
    pane.list(94, text.icons, "joy_labels",
         "additem 0 Auto\nadditem 1 Xbox\nadditem 2 Nintendo\nadditem 3 PlayStation");
    pane.list(132, text.swap, "joy_swapButtons", toggle);
    pane.list(170, text.look, "joy_sensitivity", speed);
    pane.list(208, text.invert, "joy_invertY", toggle);
    pane.list(246, text.deadzone, "joy_deadzone",
         "additem 0 0\nadditem 0.05 0.05\nadditem 0.1 0.1\nadditem 0.15 0.15\n"
         "additem 0.2 0.2\nadditem 0.25 0.25\nadditem 0.3 0.3\nadditem 0.4 0.4");
    pane.check(284, text.gyro, "joy_gyro");
    pane.list(305, text.motion, "joy_gyroSensitivity", speed);
    pane.button(78, 196, text.calibrate, "joy_calibrate", 343);
    return pane.layout;
}
