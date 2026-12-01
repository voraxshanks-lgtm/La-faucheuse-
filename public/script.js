/* =====================================
   VORAX BOT — PAIRING SYSTEM
   Frontend JavaScript
===================================== */

const API = {
    pair: "/api/pair",
    status: "/api/status"
};

const elements = {
    phone: document.getElementById("phone"),
    generate: document.getElementById("generate"),
    status: document.getElementById("status"),
    codeBox: document.getElementById("codeBox"),
    code: document.getElementById("code")
};

let currentPhone = "";
let currentCode = "";
let expirationTime = null;
let countdownInterval = null;
let statusInterval = null;

/* STATUS MESSAGE */

function showStatus(message) {
    elements.status.textContent = message;
}

/* VALIDATE PHONE */

function validatePhone(phone) {
    return /^[0-9]{8,15}$/.test(phone);
}

/* GENERATE PAIRING CODE */

async function generateCode() {
    const phone = elements.phone.value.trim();

    if (!validatePhone(phone)) {
        showStatus("Veuillez saisir un numéro valide avec indicatif.");
        return;
    }

    if (currentPhone === phone && currentCode && Date.now() < expirationTime) {
        showStatus("Une demande est déjà en cours. Code conservé.");
        return;
    }

    elements.generate.disabled = true;
    showStatus("Connexion au serveur en cours...");

    try {
        const response = await fetch(API.pair, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ phone })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Impossible de générer le code.");
        }

        if (!/^[0-9]{8}$/.test(data.code || "")) {
            throw new Error("Le serveur n'a pas fourni un code valide.");
        }

        currentPhone = phone;
        currentCode = data.code;

        // Le serveur reste la référence pour l'expiration.
        expirationTime = data.expiresAt
            ? new Date(data.expiresAt).getTime()
            : Date.now() + 5 * 60 * 1000;

        displayCode(currentCode);
        startCountdown();
        startStatusChecking();

        showStatus("Code obtenu. Validez-le dans WhatsApp.");

    } catch (error) {
        showStatus(error.message);
    } finally {
        elements.generate.disabled = false;
    }
}

/* DISPLAY CODE */

function displayCode(code) {
    elements.code.textContent = code;
    elements.codeBox.style.display = "block";
}

/* COUNTDOWN */

function startCountdown() {
    clearInterval(countdownInterval);

    updateCountdown();

    countdownInterval = setInterval(updateCountdown, 1000);
}

function updateCountdown() {
    if (!expirationTime) return;

    const remaining = Math.max(
        0,
        Math.floor((expirationTime - Date.now()) / 1000)
    );

    const minutes = Math.floor(remaining / 60);
    const seconds = remaining % 60;

    if (remaining <= 0) {
        clearInterval(countdownInterval);
        showStatus("Délai d'affichage écoulé. Vérifiez l'état du jumelage.");
        return;
    }

    showStatus(
        `Code de jumelage — Expiration dans ${minutes}:${String(seconds).padStart(2, "0")}`
    );
}

/* COPY CODE */

async function copyCode() {
    if (!/^[0-9]{8}$/.test(currentCode)) {
        showStatus("Aucun code disponible.");
        return;
    }

    try {
        await navigator.clipboard.writeText(currentCode);
        showStatus("Code copié avec succès !");
    } catch {
        showStatus("Impossible de copier le code.");
    }
}

/* CHECK CONNECTION STATUS */

async function checkStatus() {
    if (!currentPhone) return;

    try {
        const response = await fetch(
            `${API.status}?phone=${encodeURIComponent(currentPhone)}`
        );

        if (!response.ok) return;

        const data = await response.json();

        if (data.connected === true) {
            clearInterval(statusInterval);
            clearInterval(countdownInterval);

            showStatus("WhatsApp est connecté avec succès !");
            elements.generate.disabled = false;
        }

        if (data.expired === true) {
            clearInterval(statusInterval);
            clearInterval(countdownInterval);
            showStatus("Le code de jumelage a expiré.");
        }

    } catch (error) {
        console.error("Erreur de vérification :", error);
    }
}

function startStatusChecking() {
    clearInterval(statusInterval);

    checkStatus();

    statusInterval = setInterval(checkStatus, 3000);
}

/* BUTTON EVENTS */

elements.generate.addEventListener("click", generateCode);

document.querySelector(".copy").addEventListener("click", copyCode);

/* INITIALIZATION */

showStatus("En attente de connexion...");
