// ========================================
// VORAX BOT — FRONTEND CONTROLLER
// Multi-user version
// ========================================

const API = {
    pair: "/api/pair",
    status: "/api/status",
    disconnect: "/api/disconnect"
};

const elements = {
    form: document.getElementById("pairForm"),
    phone: document.getElementById("phone"),
    generate: document.getElementById("generate"),
    status: document.getElementById("status"),
    codeBox: document.getElementById("codeBox"),
    code: document.getElementById("code"),
    countdown: document.getElementById("countdown"),
    copy: document.getElementById("copyButton")
};

let currentPhone = "";
let currentCode = "";
let expirationTime = null;

let countdownTimer = null;
let statusTimer = null;
let busy = false;

// ========================================
// STATUS
// ========================================

function showStatus(message) {
    elements.status.textContent = message;
}

// ========================================
// API REQUEST
// ========================================

async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        credentials: "same-origin",
        headers: {
            ...(options.body
                ? { "Content-Type": "application/json" }
                : {}),
            ...options.headers
        }
    });

    let data;

    try {
        data = await response.json();
    } catch {
        throw new Error("Réponse invalide du serveur.");
    }

    if (!response.ok) {
        throw new Error(
            data.error || "Erreur serveur."
        );
    }

    return data;
}

// ========================================
// PAIRING CODE VALIDATION
// ========================================

function isValidPairingCode(code) {
    return typeof code === "string" &&
        /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/i.test(code);
}

// ========================================
// GENERATE PAIRING CODE
// ========================================

async function generateCode(event) {
    event.preventDefault();

    if (busy) return;

    const phone = elements.phone.value.trim();

    if (!/^[0-9]{8,15}$/.test(phone)) {
        showStatus(
            "Numéro invalide. Ajoutez votre indicatif pays."
        );
        return;
    }

    if (
        currentPhone === phone &&
        currentCode &&
        expirationTime > Date.now()
    ) {
        showStatus("Votre demande est toujours en attente.");
        return;
    }

    busy = true;
    elements.generate.disabled = true;

    showStatus("Demande de jumelage en cours...");

    try {
        const data = await apiRequest(API.pair, {
            method: "POST",
            body: JSON.stringify({ phone })
        });

        if (data.connected) {
            currentPhone = phone;
            currentCode = "";

            elements.codeBox.hidden = true;

            showStatus(
                "Compte déjà connecté. Votre session est active."
            );

            return;
        }

        if (!isValidPairingCode(data.code)) {
            throw new Error(
                "Format du code de jumelage invalide."
            );
        }

        const expiry = Number(data.expiresAt);

        if (
            !Number.isFinite(expiry) ||
            expiry <= Date.now()
        ) {
            throw new Error(
                "Le délai de validité est incorrect."
            );
        }

        currentPhone = phone;
        currentCode = data.code;
        expirationTime = expiry;

        elements.code.textContent = currentCode;
        elements.codeBox.hidden = false;

        showStatus(
            "Code obtenu. Validez-le dans votre WhatsApp."
        );

        startCountdown();
        startStatusChecking();

    } catch (error) {
        showStatus(error.message);
    } finally {
        busy = false;
        elements.generate.disabled = false;
    }
}

// ========================================
// COUNTDOWN
// ========================================

function startCountdown() {
    clearInterval(countdownTimer);

    updateCountdown();

    countdownTimer = setInterval(
        updateCountdown,
        1000
    );
}

function updateCountdown() {
    if (!expirationTime) return;

    const remaining = Math.max(
        0,
        Math.ceil((expirationTime - Date.now()) / 1000)
    );

    const minutes = Math.floor(remaining / 60);
    const seconds = remaining % 60;

    elements.countdown.textContent =
        `Temps indicatif : ${minutes}:${String(seconds).padStart(2, "0")}`;

    if (remaining === 0) {
        clearInterval(countdownTimer);

        elements.countdown.textContent =
            "Délai indicatif écoulé";

        showStatus(
            "Vérification de la connexion en cours..."
        );
    }
}

// ========================================
// COPY CODE
// ========================================

async function copyCode() {
    if (!isValidPairingCode(currentCode)) {
        showStatus("Aucun code disponible.");
        return;
    }

    try {
        await navigator.clipboard.writeText(currentCode);

        showStatus("Code copié avec succès !");
    } catch {
        showStatus(
            "Copie impossible. Sélectionnez le code manuellement."
        );
    }
}

// ========================================
// CHECK CONNECTION
// ========================================

async function checkConnection() {
    if (!currentPhone) return;

    try {
        // Le cookie propriétaire identifie la session.
        // Aucun numéro n'est envoyé dans cette requête.
        const data = await apiRequest(API.status);

        if (data.connected) {
            clearInterval(statusTimer);
            clearInterval(countdownTimer);

            elements.countdown.textContent =
                "Connexion établie";

            showStatus(
                "WhatsApp connecté avec succès !"
            );

            currentCode = "";
            elements.code.textContent = "--------";

            return;
        }

        if (data.expired) {
            clearInterval(statusTimer);
            clearInterval(countdownTimer);

            currentCode = "";
            elements.code.textContent = "--------";

            showStatus("Le code a expiré.");

            elements.countdown.textContent =
                "Code expiré";
        }

    } catch (error) {
        console.error(
            "Status error:",
            error.message
        );

        if (error.message.includes("introuvable")) {
            clearInterval(statusTimer);
            showStatus(
                "Session non reconnue. Recommencez."
            );
        }
    }
}

function startStatusChecking() {
    clearInterval(statusTimer);

    checkConnection();

    statusTimer = setInterval(
        checkConnection,
        3000
    );
}

// ========================================
// DISCONNECT
// ========================================

async function disconnect() {
    if (!currentPhone) {
        showStatus("Aucune session sélectionnée.");
        return;
    }

    try {
        const data = await apiRequest(
            API.disconnect,
            { method: "POST" }
        );

        clearInterval(statusTimer);
        clearInterval(countdownTimer);

        currentCode = "";
        currentPhone = "";
        expirationTime = null;

        elements.code.textContent = "--------";
        elements.codeBox.hidden = true;

        showStatus(
            data.message || "Session déconnectée."
        );

    } catch (error) {
        showStatus(error.message);
    }
}

// ========================================
// EVENTS
// ========================================

elements.form.addEventListener(
    "submit",
    generateCode
);

elements.copy.addEventListener(
    "click",
    copyCode
);

// ========================================
// INITIALIZATION
// ========================================

showStatus(
    "VORAX BOT prêt. En attente de connexion."
);
