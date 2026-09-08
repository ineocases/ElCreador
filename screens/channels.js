import { gameState } from "../engine/gameState.js";
import { renderHeaderHud } from "../components/HeaderHud.js";
const nf=n=>Number(n||0).toLocaleString("es-AR");
const NICHES=["Gaming","Fútbol","Vlog","Tecnología","Cocina","Periodismo","Streaming","IRL","Comedia","Educación","Documental","Podcast","Fitness"];
export function renderChannels(el){
 const c=el||document.getElementById("channelsScreen"); if(!c)return;
 const p=gameState.player, channels=p.canalesSecundarios||[], check=gameState.puedeCrearCanalSecundario();
 c.innerHTML=`<div class="page-shell compact-page channels-page">${renderHeaderHud()}
 <div class="dashboard-top"><div><div class="eyebrow">📺 TU RED DE CANALES</div><h1 class="page-title">Canales</h1><p class="page-subtitle">Tu canal principal sigue siendo el foco. Los secundarios crecen solos según constancia, fama y trayectoria.</p></div><a href="#dashboard" class="btn ghost">← Volver</a></div>
 <section class="panel"><div class="eyebrow">CANAL PRINCIPAL</div><h2>${p.canal}</h2><p>${p.niche} · <b>${nf(p.suscriptores)}</b> subs · ${nf(p.vistasTotales)} vistas</p></section>
 ${channels.map(x=>`<section class="panel"><div class="eyebrow">CANAL SECUNDARIO · ${x.niche}</div><h2>${x.nombre}</h2><div class="stat-grid four"><div class="stat-tile"><span>👥 Subs</span><strong>${nf(x.suscriptores)}</strong></div><div class="stat-tile"><span>👁️ Vistas</span><strong>${nf(x.vistasTotales)}</strong></div><div class="stat-tile"><span>🎬 Videos</span><strong>${nf(x.videosSubidos)}</strong></div><div class="stat-tile"><span>🔥 Virales</span><strong>${nf(x.virales)}</strong></div></div>${x.ultimoTrimestre?`<p class="muted">Último trimestre: ${x.ultimoTrimestre.videos} publicaciones · +${nf(x.ultimoTrimestre.vistas)} vistas · +${nf(x.ultimoTrimestre.subs)} subs.</p>`:""}</section>`).join("")}
 <section class="panel"><div class="eyebrow">ABRIR OTRO CANAL</div><h2>${channels.length>=3?"Ya tenés una red completa":"Expandí a otro nicho"}</h2><p class="muted">No vas a elegir video por video: el canal publica automáticamente. Así suma profundidad sin hacer el juego más complejo.</p>
 ${channels.length<3?`<form id="newChannelForm" class="create-input-grid"><label class="create-field"><span>NOMBRE</span><input id="secondaryName" maxlength="28" placeholder="Ej. Eros IRL" required></label><label class="create-field"><span>NICHO</span><select id="secondaryNiche">${NICHES.filter(n=>n!==p.niche).map(n=>`<option>${n}</option>`).join("")}</select></label><button class="btn primary" ${check.ok?"":"disabled"}>CREAR CANAL${check.costo?` · $${nf(check.costo)}`:""}</button></form><small class="feed-hint">${check.ok?"Se lanza con 50 subs. Tu fama ayuda a descubrirlo, pero debe crecer por mérito propio.":`🔒 ${check.motivo}`}</small>`:"<p>Máximo actual: 3 canales secundarios.</p>"}
 <div id="channelMessage"></div></section></div>`;
 c.querySelector('#newChannelForm')?.addEventListener('submit',e=>{e.preventDefault();const r=gameState.crearCanalSecundario({nombre:c.querySelector('#secondaryName').value,niche:c.querySelector('#secondaryNiche').value});if(r.ok)renderChannels(c);else c.querySelector('#channelMessage').innerHTML=`<p class="feed-warning">${r.motivo}</p>`;});
 return c;
}
export const channelsScreen={render:renderChannels}; export default channelsScreen;
