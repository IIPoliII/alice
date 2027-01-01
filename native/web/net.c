// Two-player networking. The engine keeps Quake III's client/server protocol;
// here its one remote address is the partner's browser, reached through the
// page (see tools/coop_server.js).
#include <emscripten.h>
#include <string.h>
#include "q_shared.h"
#include "qcommon.h"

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

EMSCRIPTEN_KEEPALIVE void AliceNetReceive(const unsigned char *data, int length) {
    static byte buffer[MAX_MSGLEN];
    msg_t msg;
    if (length <= 0 || length > (int)sizeof(buffer)) return;
    MSG_Init(&msg, buffer, sizeof(buffer));
    memcpy(buffer, data, length);
    msg.cursize = length;
    if (com_sv_running->integer) SV_PacketEvent(Partner(), &msg);
    else CL_PacketEvent(Partner(), &msg);
}
