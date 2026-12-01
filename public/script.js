// ========================================
// VORAX BOT — FRONTEND CONTROLLER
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

// ========================================
// STATUS
// ========================================

function showStatus(message) {
    elements.status.textContent = message;
}

// ========================================
// REQUEST HELPER
// ========================================

async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...options.headers
        }
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || "Erreur serveur.");
    }

    return data;
}

// ========================================
// GENERATE PAIRING CODE
// ========================================

async function generateCode(event) {
    event.preventDefault();

    const phone = elements.phone.value.trim();

    if (!/^[0-9]{8,15}$/.test(phone)) {
        showStatus("Numéro invalide. Ajoutez votre indicatif pays.");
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

    elements.generate.disabled = true;
    showStatus("Demande de jumelage en cours...");

    try {
        const data = await apiRequest(API.pair, {
            method: "POST",
            body: JSON.stringify({ phone })
        });

        if (data.connected) {
            showStatus("Votre compte est déjà connecté.");
            return;
        }

        if (!/^[0-9]{8}$/.test(data.code || "")) {
            throw new Error("Code de jumelage invalide.");
        }

        currentPhone = phone;
        currentCode = data.code;
        expirationTime = new Date(data.expiresAt).getTime();

        if (!Number.isFinite(expirationTime)) {
            throw new Error("Date d'expiration invalide.");
        }

        elements.code.textContent = currentCode;
        elements.codeBox.hidden = false;

        showStatus("Code obtenu. Validez-le dans WhatsApp.");

        startCountdown();
        startStatusChecking();

    } catch (error) {
        showStatus(error.message);
    } finally {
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
        Math.floor((expirationTime - Date.now()) / 1000)
    );

    const minutes = Math.floor(remaining / 60);
    const seconds = remaining % 60;

    elements.countdown.textContent =
        `Temps restant : ${minutes}:${String(seconds).padStart(2, "0")}`;

    if (remaining === 0) {
        clearInterval(countdownTimer);
        elements.countdown.textContent = "Délai écoulé";
        showStatus("Vérifiez si WhatsApp a accepté le jumelage.");
    }
}

// ========================================
// COPY CODE
// ========================================

async function copyCode() {
    if (!/^[0-9]{8}$/.test(currentCode)) {
        showStatus("Aucun code disponible.");
        return;
    }

    try {
        await navigator.clipboard.writeText(currentCode);
        showStatus("Code copié avec succès !");
    } catch {
        showStatus("Copie impossible sur cet appareil.");
    }
}

// ========================================
// CHECK CONNECTION
// ========================================

async function checkConnection() {
    if (!currentPhone) return;

    try {
        const data = await apiRequest(
            `${API.status}?phone=${encodeURIComponent(currentPhone)}`
        );

        if (data.connected) {
            clearInterval(statusTimer);
            clearInterval(countdownTimer);

            elements.countdown.textContent = "Connexion établie";
            showStatus("WhatsApp connecté avec succès !");

            currentCode = "";
            elements.code.textContent = "--------";
        }

        if (data.expired) {
            clearInterval(statusTimer);
            clearInterval(countdownTimer);

            showStatus("Le code a expiré.");
            elements.countdown.textContent = "Code expiré";
            currentCode = "";
        }

    } catch (error) {
        console.error("Status error:", error.message);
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
        await apiRequest(API.disconnect, {
            method: "POST",
            body: JSON.stringify({
                phone: currentPhone
            })
        });

        clearInterval(statusTimer);
        clearInterval(countdownTimer);

        currentCode = "";
        currentPhone = "";
        expirationTime = null;

        elements.code.textContent = "--------";
        elements.codeBox.hidden = true;

        showStatus("Session déconnectée.");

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

showStatus("VORAX BOT prêt. En attente de connexion.");
