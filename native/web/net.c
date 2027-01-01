// Two-player networking. The engine keeps Quake III's client/server protocol;
// here its one remote address is the partner's browser, reached through the
// page (see tools/coop_server.js).
#include <emscripten.h>
#include <string.h>
#include "q_shared.h"
#include "client.h"
#include "server.h"

void SV_PacketEvent(netadr_t from, msg_t *msg);
void CL_PacketEvent(netadr_t from, msg_t *msg);

EM_JS(void, send_to_page, (const void *data, int length), {
    Module.sendPacket?.(HEAPU8.slice(data, data + length));
})

static netadr_t Partner(void) {
    netadr_t address;
    memset(&address, 0, sizeof(address));
    address.type = NA_IP;
    address.ip[0] = 10;
    address.ip[3] = 2;
    address.port = BigShort(27960);
    return address;
}

void Sys_SendPacket(int length, const void *data, netadr_t to) {
    if (to.type == NA_IP) send_to_page(data, length);
}

qboolean Sys_IsLANAddress(netadr_t address) {
    return address.type == NA_LOOPBACK || address.type == NA_IP;
}

qboolean Sys_StringToAdr(const char *name, netadr_t *address) {
    if (strcmp(name, "partner")) return qfalse;
    *address = Partner();
    return qtrue;
}

// Messages between the two games that do not need a running level.
static const char toGuest[] = "\xff\xff\xff\xff" "coop ";

static void TellGuest(const char *text) {
    char message[MAX_QPATH + sizeof(toGuest)];
    if (!*Cvar_VariableString("coop_code")) return; // not hosting
    Com_sprintf(message, sizeof(message), "%s%s", toGuest, text);
    send_to_page(message, strlen(message));
}

// The partner watches the same movies, and connects as soon as a level starts.
void Coop_MovieStarted(const char *name) { TellGuest(va("movie %s", name)); }
void Coop_LevelStarted(void) { TellGuest("level"); }

static void HostSays(const char *text) {
    if (com_sv_running->integer || !Cvar_VariableIntegerValue("coop_joined")) return;
    if (!strncmp(text, "movie ", 6)) {
        // The name comes from another computer: accept nothing but a movie's.
        const char *name = text + 6;
        if (strspn(name, "abcdefghijklmnopqrstuvwxyz0123456789_.") != strlen(name)) return;
        Cvar_Set("nextmap", "");
        CL_Disconnect();
        UI_ForceMenuOff(qtrue);
        Cbuf_AddText(va("cinematic %s\n", name));
    } else if (!strcmp(text, "level") && (cls.state == CA_CINEMATIC || cls.state < CA_CONNECTING)) {
        SCR_StopCinematic();
        Cbuf_AddText("connect partner\n");
    }
}

EMSCRIPTEN_KEEPALIVE void AliceNetReceive(const unsigned char *data, int length) {
    static byte buffer[MAX_MSGLEN];
    msg_t msg;
    if (length <= 0 || length > (int)sizeof(buffer)) return;
    MSG_Init(&msg, buffer, sizeof(buffer));
    memcpy(buffer, data, length);
    msg.cursize = length;
    if (length > (int)sizeof(toGuest) - 1 && length < 256 && !memcmp(buffer, toGuest, sizeof(toGuest) - 1)) {
        char text[256] = "";
        memcpy(text, buffer + sizeof(toGuest) - 1, length - (sizeof(toGuest) - 1));
        HostSays(text);
        return;
    }
    if (com_sv_running->integer) SV_PacketEvent(Partner(), &msg);
    else CL_PacketEvent(Partner(), &msg);
}

// The co-op menu (native/port/coop_menu.inc). The page owns the connection and
// the clipboard; it answers through coop_status, coop_code and AliceCommand.
EM_JS(void, coop_to_page, (const char *action, const char *code), {
    postMessage({type: 'coop', action: UTF8ToString(action), code: UTF8ToString(code)});
})

EMSCRIPTEN_KEEPALIVE void AliceCommand(const char *text) {
    Cbuf_AddText(text);
    Cbuf_AddText("\n");
}

static qboolean Playing(void) {
    return com_sv_running->integer && cls.state == CA_ACTIVE &&
           cl.snap.valid && cl.snap.ps.stats[STAT_HEALTH] > 0;
}

// A latched change: the running level keeps its single player until the next load.
static void AllowPartner(qboolean allow) {
    Cbuf_ExecuteText(EXEC_NOW, allow ? "set sv_maxclients 2\n" : "set sv_maxclients 1\n");
}

static void Coop_Host(void) {
    AllowPartner(qtrue);
    coop_to_page("host", "");
}

static void Coop_Copy(void) { coop_to_page("copy", ""); }

// Carry the current game over to two players.
static void Coop_Resume(void) {
    if (!Playing()) return;
    Cvar_Set("coop_status", "opening");
    if (sv_maxclients->integer > 1) UI_ForceMenuOff(qtrue);
    else Cbuf_AddText("savegame coop; loadgame coop\n");
}

static void Coop_PartnerLeft(void) {
    if (!com_sv_running->integer) return;
    for (int i = 1; i < sv_maxclients->integer; ++i)
        if (svs.clients[i].state >= CS_CONNECTED) SV_DropClient(&svs.clients[i], "left the game");
}

static void Coop_Stop(void) {
    Coop_PartnerLeft();
    AllowPartner(qfalse);
    coop_to_page("leave", "");
}

static void Coop_OpenJoin(void) { Cvar_Set("coop_status", ""); }

static void Coop_Join(void) {
    const char *code = Cvar_VariableString("coop_entry");
    if (!*code) return;
    AllowPartner(qfalse);
    coop_to_page("join", code);
}

// Opened from the main menu or while hosting: show where things stand.
static void Coop_Shown(void) {
    Cbuf_AddText(*Cvar_VariableString("coop_code")
        ? "widgetcommand CoopTitle activategroup group_host\n"
        : Cvar_VariableIntegerValue("coop_joined")
        ? "widgetcommand CoopTitle activategroup group_guest\n"
        : "widgetcommand CoopTitle activategroup group_main\n");
}

// Language and model packs are chosen while the engine mounts its files, so the
// page starts it again and returns to the level that was running.
static void ApplyRestart(void) {
    const cvar_t *remastered = Cvar_Get("fs_remasteredModels", "1", CVAR_ARCHIVE | CVAR_LATCH);
    if (Cvar_VariableIntegerValue("ui_language") == g_eLanguage && !remastered->latchedString) return;
    if (Playing()) Cbuf_AddText("savegame relaunch\n");
    coop_to_page(Playing() ? "relaunch-game" : "relaunch", "");
    Cbuf_AddText("wait 300; quit\n");
}

void WebCommandsInit(void) {
    Cvar_Get("coop_status", "", 0);
    Cvar_Get("coop_code", "", 0);
    Cvar_Get("coop_entry", "", 0);
    Cvar_Get("coop_joined", "0", 0);
    Cmd_AddCommand("coop_host", Coop_Host);
    Cmd_AddCommand("coop_copy", Coop_Copy);
    Cmd_AddCommand("coop_resume", Coop_Resume);
    Cmd_AddCommand("coop_stop", Coop_Stop);
    Cmd_AddCommand("coop_open_join", Coop_OpenJoin);
    Cmd_AddCommand("coop_join", Coop_Join);
    Cmd_AddCommand("coop_shown", Coop_Shown);
    Cmd_AddCommand("coop_partner_left", Coop_PartnerLeft);
    Cmd_AddCommand("apply_restart", ApplyRestart);
}
