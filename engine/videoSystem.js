// engine/videoSystem.js
// El jugador elige 1 video destacado por trimestre.
// El resto de publicaciones se simula con un volumen razonable para 3 meses, según el nicho.
// Esto representa el volumen de publicaciones del creador, como los partidos
// jugados por un futbolista: no se elige uno por uno, pero sí cuentan en sus stats.

import formats from "../data/generator/formats.js";
import topics from "../data/generator/topics.js";
import { gameState, recalcularFama, agregarFamaLogro, actualizarFamaPorSubs } from "./gameState.js";
import { simulateWorld } from "./worldSimulation.js";

function random(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomFloat(min, max) {
    return Math.random() * (max - min) + min;
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function obtenerTemas(niche) {
    return topics[niche] || topics.Gaming || ["Gaming", "Internet", "YouTube", "Tendencias"];
}

function obtenerFormato(index) {
    if (!formats?.length) return { name: "Video", cost: 0, risk: 10 };
    return formats[index] || formats[index % formats.length];
}

function obtenerTipo(index) {
    if (index < 2) return "gratis";
    if (index < 4) return "medio";
    return "caro";
}

function analizarTema(tema, niche) {
    const t = String(tema || "").toLowerCase();
    const personasGigantes = ["messi", "cristiano ronaldo", "ibai", "coscu", "spreen", "davoo", "la cobra"];
    const personas = ["messi", "cristiano ronaldo", "coscu", "spreen", "davoo", "la cobra", "ibai"];
    const juegosMuyBuscados = ["gta vi", "fortnite", "minecraft", "roblox", "valorant", "ea sports fc"];
    const p = gameState.player || {};
    const subs = Number(p.suscriptores || 0);
    const rel = Object.values(p.relationships || {}).some(v => Number(v) >= 45);

    if (personasGigantes.some(x => t.includes(x))) {
        // Nombrar a una celebridad no significa tener acceso a ella.
        // Los encuentros reales requieren audiencia o una relación fuerte.
        const acceso = subs >= 100000 || rel || Number(p.fama || 0) >= 65;
        return acceso
            ? { impacto: 1.55, tipo: "persona", entidad: tema, hook: "PERSONA_GRANDE" }
            : { impacto: 0.98, tipo: "persona", entidad: tema, hook: "PERSONA_INALCANZABLE" };
    }
    if (personas.some(x => t.includes(x))) {
        return { impacto: 1.30, tipo: "persona", entidad: tema, hook: "PERSONA" };
    }
    if (juegosMuyBuscados.some(x => t.includes(x))) {
        return { impacto: 1.14, tipo: "juego", entidad: tema, hook: "JUEGO_TENDENCIA" };
    }
    if (["mercado de pases", "libertadores", "mundial", "balón de oro", "selección argentina"].some(x => t.includes(x))) {
        return { impacto: 1.18, tipo: "actualidad", entidad: tema, hook: "ACTUALIDAD" };
    }
    return { impacto: 1.0, tipo: "tema", entidad: tema, hook: "NORMAL" };
}

function generarTitulo(formato, tema, niche = gameState.player?.niche) {
    const analisis = analizarTema(tema);
    const tLower = String(tema || "").toLowerCase();

    // Fútbol: títulos más cercanos al contenido de stream/reacción de creadores
    // como Davoo Xeneize y La Cobra: actualidad, opinión, reacciones y debate.
    if (niche === "Fútbol") {
        if (tLower.includes("reaccionando")) return `${String(tema).toUpperCase()} 😱`;
        if (tLower.includes("mercado de pases")) return `EL MERCADO DE PASES ESTÁ COMPLETAMENTE LOCO`;
        if (tLower.includes("superclásico")) return `REACCIONANDO AL SUPERCLÁSICO: NO PUEDE SER`;
        if (tLower.includes("boca")) return `BOCA: LO QUE NADIE TE ESTÁ CONTANDO`;
        if (tLower.includes("river")) return `RIVER: MI OPINIÓN DESPUÉS DE VER ESTO`;
        if (tLower.includes("messi")) return `¿QUÉ ESTÁ PASANDO CON MESSI? MI OPINIÓN`;
        if (tLower.includes("goles")) return `REACCIONANDO A LOS MEJORES GOLES DE LA FECHA`;
        if (tLower.includes("jugador")) return `EL JUGADOR QUE ESTÁ ROMPIENDO TODO`;
        if (tLower.includes("fecha")) return `ANALIZANDO TODA LA FECHA: ¿QUIÉN FUE EL MEJOR?`;
        if (tLower.includes("predicciones")) return `MIS PREDICCIONES PARA LA PRÓXIMA FECHA`;
        return `${String(tema).toUpperCase()}: MI OPINIÓN SIN FILTRO`;
    }
    const t = String(tema || "");

    // Las personas/acontecimientos excepcionales cambian el título porque
    // representan una historia que realmente merece ser clickeada.
    if (analisis.hook === "PERSONA_INALCANZABLE") {
        return `INTENTÉ CONOCER A ${t.toUpperCase()} Y ESTO PASÓ`;
    }

    if (analisis.hook === "PERSONA_GRANDE") {
        const persona = analisis.entidad;
        if (formato.name === "Viajando a" || formato.name === "24 Horas con") return `UN DÍA CON ${persona.toUpperCase()} 😳`;
        if (formato.name === "Reaccionando a") return `REACCIONANDO A MI ENCUENTRO CON ${persona.toUpperCase()}`;
        if (formato.name === "Documental sobre") return `LA HISTORIA DETRÁS DE MI ENCUENTRO CON ${persona.toUpperCase()}`;
        return `CONOCÍ A ${persona.toUpperCase()} Y PASÓ ESTO...`;
    }

    if (analisis.hook === "PERSONA") {
        if (formato.name === "Reaccionando a") return `REACCIONANDO A ${t.toUpperCase()}`;
        return `ME ENCONTRÉ CON ${t.toUpperCase()} Y NO LO ESPERABA`;
    }

    if (analisis.hook === "JUEGO_TENDENCIA") {
        const opciones = [
            `ME PASÉ ${t.toUpperCase()} Y NO ERA COMO ESPERABA`,
            `EL MOMENTO MÁS RARO QUE TUVE EN ${t.toUpperCase()}`,
            `NO PODÍA CREER LO QUE PASÓ EN ${t.toUpperCase()}`
        ];
        return opciones[random(0, opciones.length - 1)];
    }

    if (analisis.hook === "ACTUALIDAD") {
        return `${t.toUpperCase()}: TODO LO QUE ESTÁ PASANDO`;
    }

    const plantillas = {
        Gameplay: [`Jugando ${t} por primera vez`, `NO esperaba esto en ${t}`, `La partida más rara de ${t}`],
        "Gameplay premium": [`Jugando ${t} con todo al máximo`, `Probé ${t} y pasó esto`, `¿Vale la pena ${t}?`],
        "Reaccionando a": [`Reaccionando a lo mejor de ${t}`, `NO PUEDO CREER lo que pasó con ${t}`, `Mi reacción a ${t}`],
        Challenge: [`El desafío más difícil de ${t}`, `Intenté hacer esto en ${t}`, `¿Puedo superar este desafío de ${t}?`],
        "24 Horas con": [`24 HORAS con ${t}`, `Pasé 24 horas haciendo esto: ${t}`, `24 HORAS que cambiaron todo`],
        "Viajando a": [`Viajando para conocer ${t}`, `Mi viaje para descubrir ${t}`, `NO esperaba encontrar esto en ${t}`],
        "Documental sobre": [`La historia detrás de ${t}`, `La verdad sobre ${t}`, `¿Qué pasó realmente con ${t}?`]
    };
    const opciones = plantillas[formato.name] || [`${formato.name}: ${t}`];
    return opciones[random(0, opciones.length - 1)];
}

function atributoPrincipal(formato, tema) {
    if (formato === "Gameplay" || formato === "Gameplay premium") return "algoritmo";
    if (formato === "Reaccionando a") return "carisma";
    if (formato === "Challenge") return "creatividad";
    if (formato === "24 Horas con") return "constancia";
    if (formato === "Viajando a") return "carisma";
    if (formato === "Documental sobre") return "edicion";

    return tema ? "creatividad" : "algoritmo";
}

export function generarVideos(player) {
    const temas = obtenerTemas(player.niche);
    const catalogo = [];
    const dineroDisponible = Math.max(0, Number(player.dinero) || 0);

    // Generamos opciones y después mostramos SOLO las que el jugador puede pagar.
    // Los videos baratos/gratis tienen más presencia para que una partida nueva
    // nunca quede bloqueada por falta de dinero.
    const formatosDisponibles = formats.filter(f => Number(f.cost) <= dineroDisponible);
    const formatosSeguros = formatosDisponibles.length
        ? formatosDisponibles
        : formats.filter(f => Number(f.cost) === 0);

    const usados = new Set();
    let intentos = 0;

    while (catalogo.length < 6 && intentos < 80) {
        intentos++;
        const tema = temas[random(0, temas.length - 1)];
        const formato = formatosSeguros[random(0, formatosSeguros.length - 1)];
        const clave = `${formato.name}::${tema}`;
        if (usados.has(clave)) continue;
        usados.add(clave);

        const enfoquePrincipal = atributoPrincipal(formato.name, tema);
        const enfoqueSecundario = enfoquePrincipal === "carisma" ? "humor" : "creatividad";

        const titulo = generarTitulo(formato, tema, player.niche);
        const contexto = analizarTema(tema, player.niche);

        catalogo.push({
            id: typeof crypto !== "undefined" && crypto.randomUUID
                ? crypto.randomUUID()
                : `video_${Date.now()}_${catalogo.length}`,
            titulo,
            tituloImpacto: contexto.impacto,
            tituloHook: contexto.hook,
            formato: formato.name,
            tema,
            costo: Number(formato.cost) || 0,
            riesgo: Number(formato.risk) || 0,
            tipo: formato.cost === 0 ? "gratis" : formato.cost <= 35 ? "barato" : "premium",
            enfoquePrincipal,
            enfoqueSecundario
        });
    }

    // Si el catálogo quedó corto por falta de combinaciones, completamos
    // con opciones gratuitas repetibles pero con título/ID distintos.
    while (catalogo.length < 6) {
        const tema = temas[random(0, temas.length - 1)];
        const formato = formatosSeguros[0];
        const enfoquePrincipal = atributoPrincipal(formato.name, tema);
        const enfoqueSecundario = enfoquePrincipal === "carisma" ? "humor" : "creatividad";
        const titulo = generarTitulo(formato, tema, player.niche);
        const contexto = analizarTema(tema, player.niche);
        catalogo.push({
            id: `video_${Date.now()}_${catalogo.length}_${Math.random().toString(36).slice(2,7)}`,
            titulo,
            tituloImpacto: contexto.impacto,
            tituloHook: contexto.hook,
            formato: formato.name,
            tema,
            costo: Number(formato.cost) || 0,
            riesgo: Number(formato.risk) || 0,
            tipo: formato.cost === 0 ? "gratis" : "barato",
            enfoquePrincipal,
            enfoqueSecundario
        });
    }

    // Orden económico: primero gratis/baratos, luego premium.
    return catalogo.sort((a,b) => a.costo - b.costo);
}

function potenciaBase(player) {
    const a = player.atributos || {};
    const valores = Object.values(a).map(v => Number(v) || 0);
    let potencia = valores.reduce((sum, value) => sum + value, 0) * 0.42;

    const eq = player.equipment || {};
    if (eq.pc && eq.pc !== "government_pc") potencia += 6;
    if (eq.camera && eq.camera !== "old_phone") potencia += 5;
    if (eq.microphone && eq.microphone !== "earphones") potencia += 4;

    return potencia;
}

function calcularTendencia() {
    const p = gameState.player;
    const tendencia = Array.isArray(gameState.trends)
        ? gameState.trends.find(
            t => t.activa && (t.nicho === p.niche || t.nicho === "Todos")
        )
        : null;

    return tendencia
        ? clamp(Number(tendencia.multiplicador) || 1, 1, 1.35)
        : 1;
}

// La audiencia importa mucho más a medida que el canal crece.
// 1.7M subs puede tener videos de decenas/cientos de miles de vistas;
// 50 subs sigue siendo un canal muy chico.
function bonusPretemporada(player) {
    const e = player?.pretemporada?.efecto;
    return e || null;
}

function baseVistasPorVideo(player, calidad = 1) {
    const subs = Math.max(50, Number(player?.suscriptores) || 50);
    const fama = clamp(Number(player?.fama) || 0, 0, 100);
    const a = player?.atributos || {};
    const edad = Number(player?.edad || 18);
    const staffMitiga = Number(player?.staff?.editor?.level || 0) + Number(player?.staff?.manager?.level || 0) + Number(player?.staff?.trainer?.level || 0);
    const edadFactor = edad < 30 ? 1 : Math.max(0.82, 1 - (edad - 29) * 0.012 + staffMitiga * 0.012);
    const algoritmo = Number(a.algoritmo) || 0;
    const marketing = Number(a.marketing) || 0;
    const edicion = Number(a.edicion) || 0;
    const constancia = Number(a.constancia) || 0;
    const boost = player?.boosts || {};
    const boostViews = boost.viewBoostTurns > 0 ? Number(boost.viewMultiplier || 1) : 1;

    // ESCALA DE AUDIENCIA REALISTA:
    // un video normal nace de la audiencia del canal. El descubrimiento ayuda,
    // pero ya no puede sustituir a los suscriptores ni hundir un canal grande.
    // Objetivo aproximado: ~25%-75% de los subs por video normal, con variación.
    let ratioMin, ratioMax;
    if (subs < 500) {
        ratioMin = 0.42; ratioMax = 1.45;
    } else if (subs < 1000) {
        ratioMin = 0.42; ratioMax = 1.20;
    } else if (subs < 10000) {
        ratioMin = 0.34; ratioMax = 0.90;
    } else if (subs < 100000) {
        ratioMin = 0.27; ratioMax = 0.76;
    } else if (subs < 1000000) {
        ratioMin = 0.22; ratioMax = 0.66;
    } else {
        ratioMin = 0.19; ratioMax = 0.60;
    }

    let ratio = randomFloat(ratioMin, ratioMax);
    ratio *= 0.78 + clamp(constancia / 100, 0, 1) * 0.30;
    ratio *= 0.82 + clamp(algoritmo / 100, 0, 1) * 0.30;
    ratio *= 0.86 + clamp(edicion / 100, 0, 1) * 0.22;
    ratio *= 0.90 + clamp(marketing / 100, 0, 1) * 0.16;
    ratio *= 0.90 + clamp(fama / 100, 0, 1) * 0.18;

    const efecto = bonusPretemporada(player);
    if (efecto === "marketing") ratio *= 1.12;
    if (efecto === "algoritmo") ratio *= 1.10;
    if (efecto === "edicion") ratio *= 1.12;

    const tendencia = calcularTendencia();
    ratio *= tendencia * boostViews * edadFactor * clamp(Number(calidad) || 1, 0.70, 1.20);

    // Descubrimiento adicional: importante para canales pequeños, pero acotado
    // para que 100 publicaciones no terminen en decenas de miles de vistas.
    let descubrimiento;
    if (subs < 1000) descubrimiento = random(250, 900) + Math.floor(edicion * 8);
    else if (subs < 10000) descubrimiento = random(150, 600) + Math.floor(edicion * 5);
    else if (subs < 100000) descubrimiento = random(100, 500) + Math.floor(edicion * 3);
    else descubrimiento = random(100, 450) + Math.floor(edicion * 2);

    const audiencia = Math.round(subs * ratio);
    return Math.max(50, audiencia + descubrimiento);
}
function calcularSubsPorVideo(vistas, player, viral = false) {
    const a = player.atributos || {};
    const carisma = Number(a.carisma) || 0;
    const comunidad = Number(player.comunidad) || 50;
    const fama = Number(player.fama) || 0;
    const subsActuales = Math.max(50, Number(player.suscriptores) || 50);

    // Conversión más fuerte y variable: queremos que un buen trimestre
    // realmente mueva la carrera. Sigue cayendo con el tamaño porque en un
    // canal enorme convertir cada espectador en suscriptor es mucho más difícil.
    let conversion = 0.025;

    if (subsActuales >= 1000000) conversion = 0.0035;
    else if (subsActuales >= 500000) conversion = 0.0055;
    else if (subsActuales >= 250000) conversion = 0.0080;
    else if (subsActuales >= 100000) conversion = 0.0120;
    else if (subsActuales >= 50000) conversion = 0.0150;
    else if (subsActuales >= 10000) conversion = 0.0200;
    else if (subsActuales >= 1000) conversion = 0.0280;

    // Bonificaciones más fuertes
    conversion *= 1 + clamp(carisma / 100, 0, 1) * 0.85;  // Era 0.65 - Carisma impacta más
    conversion *= 0.88 + clamp(comunidad / 100, 0, 1) * 0.35;  // Era 0.85 y 0.30
    conversion *= 0.95 + clamp(fama / 100, 0, 1) * 0.28;  // Era 0.92 y 0.20
    
    if (player?.pretemporada?.efecto === "carisma") conversion *= 1.20;  // Era 1.14
    if (viral) conversion *= randomFloat(1.40, 2.20);  // Era 1.25-1.90

    // Variación más amplia: 0.75 a 1.45 (era 0.68-1.34)
    const variacion = randomFloat(0.75, 1.45);
    let resultado = Math.round(vistas * conversion * variacion);

    // Incluso un video flojo deja crecimiento, pero el resultado normal puede
    // ser mucho mayor gracias a la conversión y a la variación.
    resultado = Math.max(15, resultado);

    if (viral) {
        // Salto viral más agresivo: 1.8 a 8.0 (era 1.5-6.5)
        const saltoViral = randomFloat(1.8, 8.0);
        resultado = Math.max(150, Math.round(resultado * saltoViral));  // Mínimo 150 (era 100)
    }

    // Probabilidad aumentada de video excepcional: 1.2% (era 0.8%)
    if (viral && Math.random() < 0.012) {
        resultado = Math.round(resultado * randomFloat(10, 35));  // Multiplicador más alto
    }

    return resultado;
}

function calcularIngresosPorVideo(vistas, player) {
    const a = player.atributos || {};
    const marketing = Number(a.marketing) || 0;
    const fama = Number(player.fama) || 0;

    // NUEVA ESCALA: Monetización más generosa
    // Monetización tipo AdSense: se desbloquea a los 1.000 subs.
    if (Number(player?.suscriptores || 0) < 1000) return 0;
    
    // RPM base más alto: 1.50 a 12.00 (era 1.00 a 8.00)
    const rpm = clamp(
        1.50 + marketing * 0.095 + fama * 0.018 + randomFloat(-0.05, 0.40),
        1.20,
        12.00
    );

    let ingreso = (Math.max(1, vistas) / 1000) * rpm;
    if (player?.pretemporada?.efecto === "marketing") ingreso *= 1.18;  // Era 1.12
    
    // Mínimo más alto para que cada video genere algo significativo
    return Math.max(0.15, ingreso);
}

function resultadoVideoManual(titulo, enfoquePrincipal, enfoqueSecundario, contexto = {}) {
    const p = gameState.player;
    const a = p.atributos || {};

    let potencia = potenciaBase(p);
    potencia += (Number(a[enfoquePrincipal]) || 0) * 0.95;
    potencia += (Number(a[enfoqueSecundario]) || 0) * 0.35;
    potencia += random(-10, 14);

    let vistas = baseVistasPorVideo(
        p,
        0.9 + clamp(potencia / 150, 0, 0.8)
    );

    // El título importa: una idea coherente y excepcional puede multiplicar
    // el interés. "Conocí a Messi" no vale lo mismo que un gameplay genérico.
    const tituloImpacto = clamp(Number(contexto.tituloImpacto) || 1, 0.85, 1.70);
    vistas *= tituloImpacto;

    const creatividad = Number(a.creatividad) || 0;
    const algoritmo = Number(a.algoritmo) || 0;
    const carisma = Number(a.carisma) || 0;
    const edicion = Number(a.edicion) || 0;
    const fama = Number(a.fama) || 0;

    // Viralidad 100% emergente: nunca se fuerza un viral por año o cantidad de videos.
    // Una cuenta de 50 subs puede explotar en su primera temporada, pero también
    // puede tardar años. La calidad, el concepto y el algoritmo solo inclinan la suerte.
    let probViral =
        0.32 +
        creatividad * 0.035 +
        algoritmo * 0.025 +
        carisma * 0.012;

    probViral *= 1 + Math.max(0, tituloImpacto - 1) * 0.85;
    if (Number(p.suscriptores || 0) < 1000) probViral *= 1.08; // descubrimiento de cuentas chicas
    probViral = clamp(probViral, 0.35, 11);

    const viral = Math.random() * 100 < probViral;
    let nivelViralidad = "normal";
    let multiplicadorViral = 1;

    if (viral) {
        // La mayoría de los virales son x2-x6. Los fenómenos realmente enormes
        // son raros y pueden aparecer en cualquier año de la carrera.
        const fenomenoRaro = Math.random() < 0.045;
        multiplicadorViral = fenomenoRaro ? randomFloat(9, 24) : randomFloat(2, 7.5);
        vistas *= multiplicadorViral;
        nivelViralidad =
            multiplicadorViral >= 9 ? "fenomeno" :
            multiplicadorViral >= 5 ? "mega_viral" :
            "viral";
    }

    vistas = Math.max(1, Math.floor(vistas));

    const nuevosSuscriptores = calcularSubsPorVideo(vistas, p, viral);
    const ingresos = calcularIngresosPorVideo(vistas, p);

    const famaGanada =
        viral ? random(1, 3) :
        Math.random() < 0.16 ? 1 :
        0;

    return {
        titulo: titulo || "Nuevo video",
        vistas,
        suscriptores: nuevosSuscriptores,
        dinero: Math.round(ingresos),
        famaGanada,
        viral,
        nivelViralidad,
        potencia: Math.round(potencia),
        enfoquePrincipal,
        enfoqueSecundario,
        rpm: (Math.round(ingresos) / Math.max(1, vistas) * 1000).toFixed(3),
        multiplicadorTendencia: calcularTendencia(),
        factorDescubrimiento: Number((1 + clamp(algoritmo / 100, 0, 1) * 0.55 + clamp(edicion / 100, 0, 1) * 0.35 + clamp(fama / 100, 0, 1) * 0.20 + (Number(p.suscriptores||0)<10000 ? 0.35 : 0)).toFixed(1)),
        multiplicadorViral
    };
}

function aplicarResultado(resultado, contarVideo = true) {
    const p = gameState.player;

    p.vistasTotales += resultado.vistas;
    p.suscriptores += resultado.suscriptores;
    actualizarFamaPorSubs(p);
    const dinero = Math.round(Number(resultado.dinero) || 0);
    p.dinero += dinero;
    p.ingresosTrimestre += dinero;
    p.ingresosGenerados = (Number(p.ingresosGenerados) || 0) + dinero;
    if (resultado.famaGanada > 0) agregarFamaLogro(p, resultado.famaGanada, resultado.viral ? "viral" : "video destacado");

    if (contarVideo) p.videosSubidos += 1;

    if (!p.stats) p.stats = {};
    p.stats.videosPublicados =
        (Number(p.stats.videosPublicados) || 0) + 1;

    p.stats.mejorVideo = Math.max(
        Number(p.stats.mejorVideo) || 0,
        resultado.vistas
    );

    if (resultado.viral) {
        p.stats.videosVirales =
            (Number(p.stats.videosVirales) || 0) + 1;
    }
}

export function procesarPublicacionVideo(
    titulo,
    enfoquePrincipal,
    enfoqueSecundario,
    contexto = {}
) {
    const resultado = resultadoVideoManual(
        titulo,
        enfoquePrincipal || "creatividad",
        enfoqueSecundario || "carisma",
        contexto
    );

    aplicarResultado(resultado, true);

    gameState.lastVideoResult = resultado;

    gameState.player.ultimoVideoResultado = {
        titulo: resultado.titulo,
        vistasGanadas: resultado.vistas,
        subsGanados: resultado.suscriptores,
        dineroGanado: resultado.dinero,
        rpmFinal: resultado.rpm,
        esViral: resultado.viral
    };

    gameState.agregarNotificacion({
        tipo: "video",
        titulo: resultado.viral
            ? "🔥 Tu video se hizo viral"
            : "📹 Video publicado",
        descripcion:
            `${resultado.titulo} consiguió ${resultado.vistas.toLocaleString()} vistas.`
    });

    return resultado;
}

function simularVideoSecundario() {
    const p = gameState.player;
    const a = p.atributos || {};

    const calidad =
        0.82 +
        clamp(
            (potenciaBase(p) +
                (Number(a.constancia) || 0) * 1.15 +
                (Number(a.algoritmo) || 0) * 0.95 +
                (Number(a.creatividad) || 0) * 0.65) / 260,
            0,
            0.95
        );

    let vistas = baseVistasPorVideo(p, calidad);

    let probViral =
        0.04 +
        (Number(a.creatividad) || 0) * 0.008 +
        (Number(p.fama) || 0) * 0.0018;
    if (p?.pretemporada?.efecto === "creatividad") probViral *= 1.35;
    probViral = clamp(probViral, 0.04, 1.60);

    const viral = Math.random() * 100 < probViral;
    if (viral) vistas *= randomFloat(2.0, 4.5);

    vistas = Math.max(1, Math.floor(vistas));

    return {
        vistas,
        viral,
        suscriptores: calcularSubsPorVideo(vistas, p, viral),
        dinero: calcularIngresosPorVideo(vistas, p)
    };
}

export function procesarPublicacionTrimestre(
    titulo,
    enfoquePrincipal,
    enfoqueSecundario,
    contexto = {}
) {
    const manualResult = procesarPublicacionVideo(
        titulo,
        enfoquePrincipal || "creatividad",
        enfoqueSecundario || "carisma",
        contexto
    );

    // El minijuego modifica SOLO el video destacado.
    // Excelente (>=90): duplica los subs de ese video y x1.4 sus vistas.
    // Fallo (<35): penalización moderada, sin matar el trimestre.
    const miniScore = Number(contexto.minigameScore);
    if (Number.isFinite(miniScore)) {
        const p = gameState.player;
        const original = gameState.lastVideoResult;

        if (original) {
            const vistasOriginales = Math.max(0, Number(original.vistas) || 0);
            const subsOriginales = Math.max(0, Number(original.suscriptores) || 0);
            const vistasAntes = Math.max(0, Number(manualResult.vistas) || 0);
            const subsAntes = Math.max(0, Number(manualResult.suscriptores) || 0);

            if (miniScore >= 90) {
                manualResult.vistas = Math.max(0, Math.round(vistasAntes * 1.40));
                manualResult.suscriptores = Math.max(0, Math.round(subsAntes * 2));
                manualResult.miniResultado = "excelente";
                manualResult.miniBonus = { vistas: 1.40, suscriptores: 2.00 };
            } else if (miniScore < 35) {
                manualResult.vistas = Math.max(0, Math.round(vistasAntes * 0.85));
                manualResult.suscriptores = Math.max(0, Math.round(subsAntes * 0.90));
                manualResult.miniResultado = "fallo";
                manualResult.miniPenalizacion = { vistas: 0.85, suscriptores: 0.90 };
                p.comunidad = Math.max(0, Number(p.comunidad || 50) - 1);
                p.reputacion = Math.max(0, Number(p.reputacion || 50) - 1);
            } else if (miniScore < 65) {
                manualResult.miniResultado = "regular";
            } else {
                manualResult.miniResultado = "bueno";
            }

            // procesarPublicacionVideo ya aplicó el resultado original.
            // Ajustamos solamente la diferencia producida por el minijuego.
            const deltaVistas = manualResult.vistas - vistasOriginales;
            const deltaSubs = manualResult.suscriptores - subsOriginales;
            p.vistasTotales = Math.max(0, Number(p.vistasTotales || 0) + deltaVistas);
            p.suscriptores = Math.max(0, Number(p.suscriptores || 0) + deltaSubs);
            actualizarFamaPorSubs(p);

            gameState.lastVideoResult = manualResult;
            p.ultimoVideoResultado = {
                ...(p.ultimoVideoResultado || {}),
                vistasGanadas: manualResult.vistas,
                subsGanados: manualResult.suscriptores,
                dineroGanado: manualResult.dinero
            };
        }
    }

    if (contexto.sponsorMention) {
        const accepted = (gameState.sponsors || []).filter(s => s.estado === "aceptado");
        const fatigue = Number(gameState.player.mencionesSponsorTrimestre || 0);
        if (accepted.length && fatigue < 2) {
            const sponsor = accepted[accepted.length - 1];
            const pago = Math.max(50, Math.round(Number(sponsor.pago || 100) * 0.12));
            manualResult.dinero += pago;
            manualResult.sponsorMention = sponsor.name;
            gameState.player.mencionesSponsorTrimestre = fatigue + 1;
            if (gameState.player.mencionesSponsorTrimestre > 2) gameState.player.comunidad = Math.max(0, Number(gameState.player.comunidad||50)-3);
        }
    }

    const constancia = Number(gameState.player.atributos?.constancia) || 0;
    const efectoConstancia = gameState.player.pretemporada?.efecto === "constancia" ? 0.12 : 0;
    const niche = String(gameState.player.niche || "Gaming");
    const rangos = {
        "Gaming": [10, 32], "Fútbol": [8, 28], "Vlog": [8, 24], "Tecnología": [6, 20],
        "Cocina": [6, 20], "Periodismo": [4, 16], "Streaming": [12, 36], "IRL": [8, 26],
        "Comedia": [6, 22], "Educación": [4, 16], "Documental": [3, 12], "Podcast": [4, 14], "Fitness": [6, 20]
    };
    const [minVideos, maxVideos] = rangos[niche] || [8, 26];
    const power = Math.max(0.65, 1.05 - (constancia / 100) * 0.22 - efectoConstancia);
    const totalVideos = minVideos + Math.floor(Math.pow(Math.random(), power) * (maxVideos - minVideos + 1));
    const videosDelResto = Math.max(0, totalVideos - 1);

    let simVistas = 0;
    let simSubs = 0;
    let simDinero = 0;
    let simFama = 0;
    let simVirales = 0;
    let mejorSimulado = 0;
    const publicacionesSecundarias = [];

    for (let i = 0; i < videosDelResto; i++) {
        const resultado = simularVideoSecundario();
        simVistas += resultado.vistas;
        simSubs += resultado.suscriptores;
        simDinero += resultado.dinero;
        simFama += resultado.viral ? 1 : 0;
        mejorSimulado = Math.max(mejorSimulado, resultado.vistas);
        if (resultado.viral) simVirales++;
        publicacionesSecundarias.push({
            tipo: resultado.viral ? "🔥 Publicación viral" : (i % 4 === 0 ? "⚡ Clip / short" : "🎬 Video"),
            vistas: resultado.vistas,
            suscriptores: resultado.suscriptores,
            viral: resultado.viral
        });
    }

    // Los subs se calculan por video, pero se acumulan sin redondear a cero.
    // Esto garantiza que 78 videos nunca puedan terminar dando 0 o 24 subs.
    const simSubsEnteros = Math.max(0, Math.round(simSubs));
    const simDineroEntero = Math.max(0, Math.round(simDinero));

    // 10 de cada ~1000 carreras tienen una temporada de suerte extraordinaria.
    // No se fuerza por cantidad de videos: es una anomalía del algoritmo.
    if (Number(gameState.time.año) === 2026 && !gameState.player.suertePrimeraTemporada && Math.random() < 0.005) {
        const jackpotSubs = random(100000, 500000);
        const jackpotViews = Math.round(jackpotSubs * randomFloat(7, 16));
        const jackpotMoney = Math.round(jackpotViews / 1000 * randomFloat(1.4, 3.2));
        gameState.player.suertePrimeraTemporada = true;
        gameState.player.suertePrimeraTemporadaResultado = { subs: jackpotSubs, vistas: jackpotViews, dinero: jackpotMoney };
        simSubs += jackpotSubs;
        simVistas += jackpotViews;
        simDinero += jackpotMoney;
        simFama += random(8, 20);
    }
    // IMPORTANTE: los videos secundarios son publicaciones reales del canal.
    // Antes se normalizaban para que el video destacado representara 22%-38%
    // del trimestre. Eso hacía que 100+ videos pudieran terminar con apenas
    // 30k-40k vistas aunque el canal tuviera miles de suscriptores.
    //
    // Ahora cada publicación conserva su rendimiento independiente y el total
    // escala con los suscriptores actuales del canal, sus atributos y el
    // descubrimiento. El cálculo apunta a una relación visible entre subs y
    // vistas por video, en vez de comprimir el trimestre. El video destacado sigue siendo especial por su propio
    // resultado, no porque comprima artificialmente al resto.
    const simSubsFinal = Math.max(0, Math.round(simSubs));
    const simDineroFinal = Math.max(0, Math.round(simDinero));
    const simFamaEntera = Math.min(3, simFama);

    const p = gameState.player;
    p.vistasTotales += simVistas;
    p.suscriptores += simSubsFinal;
    actualizarFamaPorSubs(p);
    p.dinero += simDineroFinal;
    p.ingresosTrimestre += simDineroFinal;
    p.ingresosGenerados = (Number(p.ingresosGenerados) || 0) + simDineroFinal;
    p.ingresosDesglose ||= { publicidad:0, sponsors:0, negocios:0, afiliados:0, donaciones:0 };
    p.ingresosDesglose.publicidad = (Number(p.ingresosDesglose.publicidad)||0) + simDineroFinal;
    // Donaciones ocasionales: más probables con comunidad alta y en videos destacados.
    const donaciones = Math.random() < (0.05 + Number(p.comunidad||0)/2000) ? Math.round((Number(p.comunidad||0)/100) * randomFloat(5,80)) : 0;
    if (donaciones > 0) { p.dinero += donaciones; p.ingresosTrimestre += donaciones; p.ingresosGenerados += donaciones; p.ingresosDesglose.donaciones += donaciones; }
    if (simFamaEntera > 0) agregarFamaLogro(p, simFamaEntera, "virales del trimestre");

    p.videosSubidos += videosDelResto;
    if (!p.stats) p.stats = {};
    p.stats.videosPublicados =
        (Number(p.stats.videosPublicados) || 0) + videosDelResto;
    p.stats.mejorVideo = Math.max(
        Number(p.stats.mejorVideo) || 0,
        mejorSimulado
    );
    p.stats.videosVirales =
        (Number(p.stats.videosVirales) || 0) + simVirales;

    const actividad = {
        año: gameState.time.año,
        trimestre: gameState.time.trimestre,
        videos: totalVideos,
        vistas: Math.floor(manualResult.vistas + simVistas),
        suscriptores: manualResult.suscriptores + simSubsFinal,
        dinero: Math.round(manualResult.dinero + simDineroFinal),
        fama: manualResult.famaGanada + simFamaEntera,
        virales: (manualResult.viral ? 1 : 0) + simVirales,
        mejorVideo: Math.max(manualResult.vistas, mejorSimulado),
        publicaciones: [
            { tipo:"⭐ Destacado", titulo:manualResult.titulo, vistas:manualResult.vistas, suscriptores:manualResult.suscriptores, viral:manualResult.viral },
            ...publicacionesSecundarias.slice().sort((a,b)=>b.vistas-a.vistas).slice(0,6)
        ]
    };

    p.actividadTrimestre = actividad;

    if (p.boosts?.viewBoostTurns > 0) {
        p.boosts.viewBoostTurns -= 1;
        if (p.boosts.viewBoostTurns <= 0) {
            p.boosts.viewBoostTurns = 0;
            p.boosts.viewMultiplier = 1;
        }
    }

    // Los canales secundarios corren en paralelo, sin obligar al jugador a
    // administrar cada publicación. Mantienen la idea de constancia sin sumar micromanagement.
    const secundarios = typeof gameState.simularCanalesSecundarios === "function"
        ? gameState.simularCanalesSecundarios()
        : null;
    if (secundarios) actividad.canalesSecundarios = secundarios;

    p[`historialTrimestre${gameState.time.trimestre}`] = actividad;

    const quarterResult = {
        año: gameState.time.año,
        trimestre: gameState.time.trimestre,
        manualVideo: manualResult,
        totalVideos,
        totalVistas: actividad.vistas,
        totalSubs: actividad.suscriptores,
        totalDinero: actividad.dinero,
        totalFama: actividad.fama,
        simulatedVideos: videosDelResto,
        simVistas: Math.floor(simVistas),
        simSubs: simSubsFinal,
        simDinero: simDineroFinal,
        simFama: simFamaEntera,
        virales: actividad.virales,
        publicaciones: actividad.publicaciones || [],
        canalesSecundarios: actividad.canalesSecundarios || []
    };

    gameState.lastQuarterResult = quarterResult;

    // El mundo avanza al mismo tiempo que el jugador. Los demás creadores
    // publican, ganan seguidores y generan noticias aunque el jugador no los vea.
    simulateWorld(gameState);
    gameState.actualizarPulsoMundo?.();
    gameState.carreraHitos?.();

    // Generar oportunidades automáticamente: eventos, sponsors y colaboraciones
    // aparecen solos durante el juego cuando se dan las condiciones.
    gameState.generarEventoPendiente();
    gameState.generarOfertaSponsor();
    gameState.generarCollabOfertaAleatoria();

    gameState.guardar();
    return quarterResult;
}

export default {
    generarVideos,
    procesarPublicacionVideo,
    procesarPublicacionTrimestre
};
