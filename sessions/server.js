// ========================================
// VORAX BOT — SECURE MULTI-USER SERVER
// Node.js + Express + Baileys
// ========================================

const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const crypto = require("crypto");

const {
    requestPairingCode,
    getConnectionStatus,
    disconnectSession
} = require("./whatsapp");

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.SESSION_SECRET;

if (!SECRET || SECRET.length < 32) {
    throw new Error(
        "SESSION_SECRET doit contenir au moins 32 caractères."
    );
}

app.set("trust proxy", 1);

app.use(helmet({
    contentSecurityPolicy: false
}));

app.use(express.json({ limit: "10kb" }));

app.use(express.static(path.join(__dirname, "public")));

// ========================================
// TEMPORARY OWNER MANAGEMENT
// ========================================

// En mémoire uniquement : à remplacer par un stockage
// persistant avant une utilisation publique à grande échelle.

const phoneOwners = new Map();
const pendingPhones = new Set();

const COOKIE_NAME = "vorax_owner";
const COOKIE_TTL = 24 * 60 * 60 * 1000;

// ========================================
// SIGNED OWNER COOKIE
// ========================================

function sign(value) {
    return crypto
        .createHmac("sha256", SECRET)
        .update(value)
        .digest("hex");
}

function createOwnerToken(phone) {
    const payload = Buffer.from(JSON.stringify({
        phone,
        ownerId: crypto.randomBytes(24).toString("hex"),
        expiresAt: Date.now() + COOKIE_TTL
    })).toString("base64url");

    return `${payload}.${sign(payload)}`;
}

function readCookie(req, name) {
    const cookies = req.headers.cookie || "";

    const item = cookies
        .split(";")
        .map(value => value.trim())
        .find(value => value.startsWith(name + "="));

    return item
        ? decodeURIComponent(item.slice(name.length + 1))
        : null;
}

function getOwner(req) {
    const token = readCookie(req, COOKIE_NAME);

    if (!token) return null;

    const parts = token.split(".");

    if (parts.length !== 2) return null;

    const [payload, signature] = parts;
    const expected = sign(payload);

    const a = Buffer.from(signature);
    const b = Buffer.from(expected);

    if (
        a.length !== b.length ||
        !crypto.timingSafeEqual(a, b)
    ) {
        return null;
    }

    try {
        const data = JSON.parse(
            Buffer.from(payload, "base64url").toString()
        );

        if (
            !data.phone ||
            !data.ownerId ||
            data.expiresAt < Date.now()
        ) {
            return null;
        }

        if (phoneOwners.get(data.phone) !== data.ownerId) {
            return null;
        }

        return data;
    } catch {
        return null;
    }
}

function setOwnerCookie(res, token) {
    const secure = process.env.NODE_ENV === "production";

    res.cookie(COOKIE_NAME, token, {
        httpOnly: true,
        secure,
        sameSite: "strict",
        path: "/api",
        maxAge: COOKIE_TTL
    });
}

function clearOwnerCookie(res) {
    res.clearCookie(COOKIE_NAME, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/api"
    });
}

// ========================================
// RATE LIMITING
// ========================================

const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: "draft-7",
    legacyHeaders: false
});

const pairingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-7",
    legacyHeaders: false
});

app.use("/api", apiLimiter);

// ========================================
// HEALTH CHECK
// ========================================

app.get("/api/health", (req, res) => {
    res.json({
        service: "VORAX BOT",
        status: "online",
        engine: "Baileys"
    });
});

// ========================================
// GENERATE PAIRING CODE
// ========================================

app.post(
    "/api/pair",
    pairingLimiter,
    async (req, res) => {
        const { phone } = req.body || {};

        if (
            typeof phone !== "string" ||
            !/^[0-9]{8,15}$/.test(phone)
        ) {
            return res.status(400).json({
                error: "Numéro WhatsApp invalide."
            });
        }

        const currentOwner = getOwner(req);

        // Un navigateur ne gère qu'un numéro à la fois.
        if (
            currentOwner &&
            currentOwner.phone !== phone
        ) {
            return res.status(409).json({
                error: "Déconnectez votre session actuelle avant d'en créer une autre."
            });
        }

        const assignedOwner = phoneOwners.get(phone);

        if (
            assignedOwner &&
            (!currentOwner ||
             currentOwner.ownerId !== assignedOwner)
        ) {
            return res.status(409).json({
                error: "Ce numéro possède déjà une session active."
            });
        }

        if (pendingPhones.has(phone)) {
            return res.status(429).json({
                error: "Une demande est déjà en cours pour ce numéro."
            });
        }

        pendingPhones.add(phone);

        try {
            const result = await requestPairingCode(phone);

            if (result.connected) {
                return res.json({
                    connected: true,
                    message: "Compte déjà connecté."
                });
            }

            if (!result.code) {
                return res.status(503).json({
                    error: "Code de jumelage indisponible."
                });
            }

            const ownerId = currentOwner
                ? currentOwner.ownerId
                : crypto.randomBytes(24).toString("hex");

            phoneOwners.set(phone, ownerId);

            const token = createOwnerToken(phone);

            // Le cookie et la carte doivent partager le même ownerId.
            const payload = JSON.parse(
                Buffer.from(token.split(".")[0], "base64url").toString()
            );

            phoneOwners.set(phone, payload.ownerId);

            setOwnerCookie(res, token);

            res.set("Cache-Control", "no-store");

            return res.json({
                success: true,
                code: result.code,
                expiresAt: result.expiresAt
            });

        } catch (error) {
            console.error("PAIR ERROR:", error.message);

            return res.status(500).json({
                error: "Impossible de demander le code."
            });

        } finally {
            pendingPhones.delete(phone);
        }
    }
);

// ========================================
// CONNECTION STATUS
// ========================================

app.get("/api/status", (req, res) => {
    const owner = getOwner(req);

    if (!owner) {
        return res.status(401).json({
            error: "Session propriétaire introuvable."
        });
    }

    const result = getConnectionStatus(owner.phone);

    res.set("Cache-Control", "no-store");

    return res.json(result);
});

// ========================================
// DISCONNECT
// ========================================

app.post("/api/disconnect", async (req, res) => {
    const owner = getOwner(req);

    if (!owner) {
        return res.status(401).json({
            error: "Session propriétaire introuvable."
        });
    }

    try {
        const disconnected = await disconnectSession(owner.phone);

        phoneOwners.delete(owner.phone);
        clearOwnerCookie(res);

        return res.json({
            success: disconnected,
            message: disconnected
                ? "Session déconnectée."
                : "Aucune session trouvée."
        });

    } catch (error) {
        console.error("DISCONNECT ERROR:", error.message);

        return res.status(500).json({
            error: "Déconnexion impossible."
        });
    }
});

// ========================================
// API 404
// ========================================

app.use("/api", (req, res) => {
    res.status(404).json({
        error: "API introuvable."
    });
});

// ========================================
// ERROR HANDLER
// ========================================

app.use((error, req, res, next) => {
    console.error("SERVER ERROR:", error.message);

    if (res.headersSent) return next(error);

    res.status(500).json({
        error: "Erreur interne du serveur."
    });
});

// ========================================
// START SERVER
// ========================================

app.listen(PORT, "0.0.0.0", () => {
    console.log("================================");
    console.log("       VORAX BOT SERVER");
    console.log("================================");
    console.log("Port:", PORT);
    console.log("Engine: Baileys");
    console.log("Status: Running");
});
