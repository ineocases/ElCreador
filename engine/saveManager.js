// engine/saveManager.js - Sistema unificado de guardado
// USA LA MISMA KEY que gameState.guardar(): "elCreador_saveData"

import { gameState, normalizarGameState } from './gameState.js';
import { validateLocalSave } from '../security.js';

const saveManager = {

    SAVE_KEY: 'elCreador_saveData',

    // =====================================================
    // GUARDAR LOCAL
    // =====================================================

    saveLocal() {

        try {
            const dataToSave = {
                player: gameState.player,
                time: gameState.time,
                inventory: gameState.inventory,
                notifications: gameState.notifications,
                creators: gameState.creators,
                trends: gameState.trends,
                worldRanking: gameState.worldRanking,
                worldMovers: gameState.worldMovers,
                worldPulse: gameState.worldPulse,
                sponsors: gameState.sponsors,
                campaigns: gameState.campaigns,
                pendingCampaignOffer: gameState.pendingCampaignOffer,
                worldNews: gameState.worldNews,
                worldYearNews: gameState.worldYearNews,
                worldDramaHistory: gameState.worldDramaHistory,
                pendingSponsorOffer: gameState.pendingSponsorOffer,
                pendingEvent: gameState.pendingEvent,
                pendingCollabOffer: gameState.pendingCollabOffer,
                pendingVideoSelection: gameState.pendingVideoSelection,
                boosts: gameState.boosts,
                lastYearSummary: gameState.lastYearSummary,
                lastQuarterResult: gameState.lastQuarterResult,
                lastVideo: gameState.lastVideo,
                lastVideoResult: gameState.lastVideoResult,
                ultimoEventoResultado: gameState.ultimoEventoResultado,
                lastAwardsResults: gameState.lastAwardsResults,
                lastCollab: gameState.lastCollab,
                savedAt: Date.now()
            };

            localStorage.setItem(
                this.SAVE_KEY,
                JSON.stringify(dataToSave)
            );

            console.log("💾 Partida guardada localmente.");
            return true;

        } catch (error) {
            console.error("❌ Error al guardar local:", error);
            return false;
        }
    },

    // =====================================================
    // CARGAR LOCAL
    // =====================================================

    loadLocal() {

        try {
            const savedData = localStorage.getItem(this.SAVE_KEY);

            if (!savedData) {
                return false;
            }

            if (!validateLocalSave(savedData)) {
                console.warn("⚠️ Save inválido o demasiado grande; se ignora.");
                return false;
            }

            const parsedData = JSON.parse(savedData);

            if (parsedData.player) gameState.player = parsedData.player;

            if (parsedData.time) {
                gameState.time = parsedData.time;
            } else {
                gameState.time = {
                    año: gameState.player.año,
                    trimestre: gameState.player.trimestre
                };
            }

            if (Array.isArray(parsedData.inventory)) {
                gameState.inventory = parsedData.inventory;
            } else {
                gameState.inventory = [];
            }

            if (Array.isArray(parsedData.notifications)) {
                gameState.notifications = parsedData.notifications;
            } else {
                gameState.notifications = [];
            }

            if (Array.isArray(parsedData.creators)) {
                gameState.creators = parsedData.creators;
            }

            if (Array.isArray(parsedData.trends)) {
                gameState.trends = parsedData.trends;
            } else {
                gameState.trends = [];
            }

            gameState.worldRanking = Array.isArray(parsedData.worldRanking) ? parsedData.worldRanking : [];
            gameState.worldMovers = Array.isArray(parsedData.worldMovers) ? parsedData.worldMovers : [];
            gameState.worldPulse = parsedData.worldPulse || null;

            if (Array.isArray(parsedData.sponsors)) {
                gameState.sponsors = parsedData.sponsors;
            } else {
                gameState.sponsors = [];
            }
            gameState.campaigns = Array.isArray(parsedData.campaigns) ? parsedData.campaigns : [];
            gameState.pendingCampaignOffer = parsedData.pendingCampaignOffer || null;

            gameState.worldNews = Array.isArray(parsedData.worldNews) ? parsedData.worldNews : [];
            gameState.worldYearNews = Array.isArray(parsedData.worldYearNews) ? parsedData.worldYearNews : [];
            gameState.worldDramaHistory = Array.isArray(parsedData.worldDramaHistory) ? parsedData.worldDramaHistory : [];

            gameState.pendingSponsorOffer = parsedData.pendingSponsorOffer || null;
            gameState.pendingEvent = parsedData.pendingEvent || null;
            gameState.pendingCollabOffer = parsedData.pendingCollabOffer || null;
            gameState.pendingVideoSelection = parsedData.pendingVideoSelection || null;
            gameState.boosts = parsedData.boosts || gameState.boosts || {};
            gameState.lastYearSummary = parsedData.lastYearSummary || null;
            gameState.lastQuarterResult = parsedData.lastQuarterResult || null;
            gameState.lastVideo = parsedData.lastVideo || null;
            gameState.lastVideoResult = parsedData.lastVideoResult || null;
            gameState.ultimoEventoResultado = parsedData.ultimoEventoResultado || null;
            gameState.lastAwardsResults = parsedData.lastAwardsResults || null;
            gameState.lastCollab = parsedData.lastCollab || null;

            normalizarGameState();

            console.log("📂 Partida cargada localmente.");
            return true;

        } catch (error) {
            console.error("❌ Error al cargar partida local:", error);
            return false;
        }
    },

    // =====================================================
    // EXISTE PARTIDA
    // =====================================================

    hasSave() {

    try {

        const raw =
            localStorage.getItem(
                this.SAVE_KEY
            );

        if (!raw) {
            return false;
        }

        if (!validateLocalSave(raw)) return false;

        const data =
            JSON.parse(raw);

        if (!data.player) {
            return false;
        }

        /*
         * Una partida válida tiene que haber sido
         * iniciada desde Crear Canal.
         */

        if (
            data.player.partidaIniciada !== true
        ) {
            return false;
        }

        if (
            !data.player.nombre ||
            !data.player.canal
        ) {
            return false;
        }

        return true;

    } catch (error) {

        console.warn(
            "⚠️ Save inválido:",
            error
        );

        return false;
    }
},

    // =====================================================
    // BORRAR PARTIDA
    // =====================================================

    deleteSave() {
        localStorage.removeItem(this.SAVE_KEY);
        console.log("🗑️ Partida borrada.");
    },

    // =====================================================
    // GUARDADO COMPLETO
    // =====================================================

    saveEverything() {
        return this.saveLocal();
    }
};

export default saveManager;
