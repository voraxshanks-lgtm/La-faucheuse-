// ========================================
// VORAX BOT — WHATSAPP ENGINE
// Node.js + Baileys
// ========================================

const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason
} = require("@whiskeysockets/baileys");

const pino = require("pino");
const path = require("path");
const fs = require("fs");

const SESSION_DIR = path.join(__dirname, "sessions");

if (!fs.existsSync(SESSION_DIR)) {
    fs.mkdirSync(SESSION_DIR, { recursive: true });
}

const sessions = new Map();

async function requestPairingCode(phone) {
    if (!/^[0-9]{8,15}$/.test(phone)) {
        throw new Error("Numéro WhatsApp invalide.");
    }

    const existing = sessions.get(phone);

    if (existing?.code && existing.expiresAt > Date.now()) {
        return {
            code: existing.code,
            expiresAt: existing.expiresAt
        };
    }

    if (existing?.status === "connected") {
        throw new Error("Ce numéro est déjà connecté.");
    }

    const sessionPath = path.join(
        SESSION_DIR,
        phone
    );

    const { state, saveCreds } =
        await useMultiFileAuthState(sessionPath);

    const socket = makeWASocket({
        auth: state,
        logger: pino({ level: "silent" }),
        printQRInTerminal: false,
        browser: ["VORAX BOT", "Chrome", "1.0.0"]
    });

    const session = {
        socket,
        code: null,
        expiresAt: null,
        status: "connecting"
    };

    sessions.set(phone, session);

    socket.ev.on("creds.update", saveCreds);

    socket.ev.on("connection.update", (update) => {
        const { connection } = update;

        if (connection === "open") {
            session.status = "connected";
            session.code = null;
        }

        if (connection === "close") {
            session.status = "disconnected";
        }
    });

    if (!state.creds.registered) {
        const code = await socket.requestPairingCode(phone);

        session.code = code;
        session.expiresAt = Date.now() + 5 * 60 * 1000;

        return {
            code,
            expiresAt: session.expiresAt
        };
    }

    session.status = "connected";

    return {
        connected: true,
        status: session.status
    };
}

function getConnectionStatus(phone) {
    const session = sessions.get(phone);

    if (!session) {
        return {
            connected: false,
            status: "not_found"
        };
    }

    return {
        connected: session.status === "connected",
        status: session.status,
        expired: Boolean(
            session.expiresAt &&
            Date.now() > session.expiresAt
        )
    };
}

async function disconnectSession(phone) {
    const session = sessions.get(phone);

    if (!session) {
        return false;
    }

    await session.socket.logout();

    sessions.delete(phone);

    return true;
}

module.exports = {
    requestPairingCode,
    getConnectionStatus,
    disconnectSession
};
