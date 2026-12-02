// ========================================
// VORAX BOT — WHATSAPP ENGINE
// Node.js + Baileys
// ========================================

const {
    default: makeWASocket,
    useMultiFileAuthState
} = require("@whiskeysockets/baileys");

const pino = require("pino");
const path = require("path");
const fs = require("fs");

const SESSION_DIR = path.join(__dirname, "sessions");

fs.mkdirSync(SESSION_DIR, { recursive: true });

const sessions = new Map();
const pendingRequests = new Map();

const CODE_TTL = 5 * 60 * 1000;

function validatePhone(phone) {
    return (
        typeof phone === "string" &&
        /^[0-9]{8,15}$/.test(phone)
    );
}

function getConnectionStatus(phone) {
    if (!validatePhone(phone)) {
        throw new Error("Numéro WhatsApp invalide.");
    }

    const session = sessions.get(phone);

    if (!session) {
        return {
            connected: false,
            status: "not_found",
            expired: false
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

async function requestPairingCode(phone) {
    if (!validatePhone(phone)) {
        throw new Error("Numéro WhatsApp invalide.");
    }

    // Éviter plusieurs demandes simultanées
    if (pendingRequests.has(phone)) {
        return pendingRequests.get(phone);
    }

    const existing = sessions.get(phone);

    if (existing?.status === "connected") {
        return {
            connected: true,
            status: "connected"
        };
    }

    if (
        existing?.code &&
        existing.expiresAt > Date.now()
    ) {
        return {
            code: existing.code,
            expiresAt: existing.expiresAt
        };
    }

    const request = createSession(phone);

    pendingRequests.set(phone, request);

    try {
        return await request;
    } finally {
        pendingRequests.delete(phone);
    }
}

async function createSession(phone) {
    const sessionPath = path.join(SESSION_DIR, phone);

    let socket;

    try {
        const { state, saveCreds } =
            await useMultiFileAuthState(sessionPath);

        socket = makeWASocket({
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
            if (update.connection === "open") {
                session.status = "connected";
                session.code = null;
                session.expiresAt = null;
            }

            if (update.connection === "close") {
                session.status = "disconnected";
                session.code = null;
            }
        });

        if (state.creds.registered) {
            return {
                connected: false,
                status: "connecting"
            };
        }

        const code = await socket.requestPairingCode(phone);

        session.code = code;
        session.expiresAt = Date.now() + CODE_TTL;

        return {
            code,
            expiresAt: session.expiresAt
        };

    } catch (error) {
        if (socket) {
            try {
                socket.end(error);
            } catch (_) {}
        }

        sessions.delete(phone);

        throw new Error(
            "Impossible de créer la session WhatsApp."
        );
    }
}

async function disconnectSession(phone) {
    if (!validatePhone(phone)) {
        throw new Error("Numéro WhatsApp invalide.");
    }

    const session = sessions.get(phone);

    if (!session) {
        return false;
    }

    try {
        await session.socket.logout();
    } finally {
        sessions.delete(phone);
    }

    return true;
}

module.exports = {
    requestPairingCode,
    getConnectionStatus,
    disconnectSession
};
