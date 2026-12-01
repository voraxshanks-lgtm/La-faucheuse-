// ========================================
// VORAX BOT — MAIN SERVER
// Node.js + Express + Baileys
// ========================================

const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");

const {
    requestPairingCode,
    getConnectionStatus,
    disconnectSession
} = require("./whatsapp");

const app = express();
const PORT = process.env.PORT || 3000;

// MIDDLEWARE
app.use(helmet({
    contentSecurityPolicy: false
}));

app.use(express.json({ limit: "10kb" }));

app.use(express.static(
    path.join(__dirname, "public")
));

// RATE LIMITING
const pairingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-7",
    legacyHeaders: false
});

// HEALTH CHECK
app.get("/api/health", (req, res) => {
    res.json({
        service: "VORAX BOT",
        status: "online",
        engine: "Baileys"
    });
});

// GENERATE PAIRING CODE
app.post(
    "/api/pair",
    pairingLimiter,
    async (req, res) => {
        try {
            const { phone } = req.body;

            if (
                typeof phone !== "string" ||
                !/^[0-9]{8,15}$/.test(phone)
            ) {
                return res.status(400).json({
                    error: "Numéro WhatsApp invalide."
                });
            }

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

            res.json({
                success: true,
                code: result.code,
                expiresAt: result.expiresAt
            });

        } catch (error) {
            console.error("PAIR ERROR:", error.message);

            res.status(500).json({
                error: "Impossible de demander le code."
            });
        }
    }
);

// CONNECTION STATUS
app.get("/api/status", (req, res) => {
    const phone = req.query.phone;

    if (
        typeof phone !== "string" ||
        !/^[0-9]{8,15}$/.test(phone)
    ) {
        return res.status(400).json({
            error: "Numéro invalide."
        });
    }

    const result = getConnectionStatus(phone);

    res.json(result);
});

// DISCONNECT SESSION
app.post("/api/disconnect", async (req, res) => {
    try {
        const { phone } = req.body;

        if (
            typeof phone !== "string" ||
            !/^[0-9]{8,15}$/.test(phone)
        ) {
            return res.status(400).json({
                error: "Numéro invalide."
            });
        }

        const disconnected = await disconnectSession(phone);

        res.json({
            success: disconnected,
            message: disconnected
                ? "Session déconnectée."
                : "Aucune session trouvée."
        });

    } catch (error) {
        console.error("DISCONNECT ERROR:", error.message);

        res.status(500).json({
            error: "Déconnexion impossible."
        });
    }
});

// API 404
app.use("/api", (req, res) => {
    res.status(404).json({
        error: "API introuvable."
    });
});

// GLOBAL ERROR HANDLER
app.use((error, req, res, next) => {
    console.error("SERVER ERROR:", error.message);

    if (res.headersSent) return next(error);

    res.status(500).json({
        error: "Erreur interne du serveur."
    });
});

// START SERVER
app.listen(PORT, "0.0.0.0", () => {
    console.log("================================");
    console.log("       VORAX BOT SERVER");
    console.log("================================");
    console.log("Port:", PORT);
    console.log("Engine: Baileys");
    console.log("Status: Running");
});
