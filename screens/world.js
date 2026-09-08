import { gameState } from "../engine/gameState.js";
import { renderHeaderHud } from "../components/HeaderHud.js";

const nf=n=>Number(n||0).toLocaleString("es-AR");

function rankRows(items, playerPos){
 return items.map(x=>`<div class="world-rank-row ${x.esJugador?"is-player":""}">
   <span class="world-pos">#${x.posicion}</span><div class="world-avatar">${x.esJugador?"🎬":(x.nicho||"?").slice(0,1)}</div>
   <div class="world-name"><b>${x.nombre}</b><small>${x.nicho} · ${x.pais}</small></div><strong>${nf(x.seguidores)}</strong>
   ${x.esJugador?`<em>VOS</em>`:""}
 </div>`).join("");
}

export function renderWorld(el){
 const c=el||document.getElementById("worldScreen"); if(!c)return;
 const p=gameState.player;
 const ranking=gameState.calcularRankingMundial(20);
 const trends=(gameState.trends||[]).filter(t=>t.activa);
 const mine=trends.find(t=>t.nicho===p.niche);
 const global=trends.find(t=>t.nicho==="Todos");
 const movers=(gameState.worldMovers||[]).slice(0,5);
 const news=(gameState.worldNews||[]).slice(-10).reverse();
 c.innerHTML=`<div class="page-shell compact-page world-page">${renderHeaderHud()}
 <div class="dashboard-top"><div><div class="eyebrow">🌎 EL MUNDO DE LOS CREADORES</div><h1 class="page-title">La escena está viva.</h1><p class="page-subtitle">Los demás creadores publican, crecen, se caen y te pueden sacar del ranking mientras vos jugás tu carrera.</p></div><a href="#dashboard" class="btn ghost">← Volver</a></div>
 <section class="world-hero panel"><div><span class="eyebrow">TU POSICIÓN</span><h2>#${ranking.jugador?.posicion||"—"} <small>del mundo</small></h2><p>${nf(p.suscriptores)} subs · mejor posición histórica #${p.mejorPosicionMundial||ranking.jugador?.posicion||"—"}</p></div><div class="world-hero-side"><span>NICHO</span><b>${p.niche}</b><small>Ranking específico: #${gameState.calcularRankingNicho().posicion}</small></div></section>
 <div class="world-grid">
  <section class="panel"><div class="eyebrow">📈 LO QUE ESTÁ PEGANDO</div><div class="trend-list">${mine?`<div class="trend-card hot"><span>🔥</span><div><b>${mine.tema}</b><small>${p.niche} · +${mine.intensidad}% de fuerza</small></div></div>`:""}${global?`<div class="trend-card"><span>🌐</span><div><b>${global.tema}</b><small>Todos los nichos · +${global.intensidad}%</small></div></div>`:""}</div><p class="muted">Las tendencias cambian cada trimestre. Aprovecharlas ayuda, pero perseguir todo también puede alejarte de tu identidad.</p></section>
  <section class="panel"><div class="eyebrow">🚀 LOS QUE MÁS SUBIERON</div>${movers.length?movers.map((x,i)=>`<div class="world-mover"><span>${i+1}</span><div><b>${x.nombre}</b><small>${x.nicho}</small></div><strong>+${nf(x.cambio)}</strong></div>`).join(""):"<p class="muted">Todavía no hay suficiente actividad del mundo.</p>"}</section>
 </div>
 <section class="panel"><div class="eyebrow">🏆 TOP 20 · SUSCRIPTORES</div><div class="world-ranking">${rankRows(ranking.top)}</div></section>
 <section class="panel"><div class="eyebrow">📰 ÚLTIMAS NOTICIAS</div>${news.length?news.map(n=>`<div class="world-news-row"><span>${n.type==="viral"?"🔥":n.type==="drama"?"⚠️":n.type==="sponsor"?"💼":"🤝"}</span><p>${n.text}</p></div>`).join(""):"<p class="muted">Todavía no pasó nada importante. Seguí jugando.</p>"}</section>
 </div>`;
 return c;
}
export const worldScreen={render:renderWorld}; export default worldScreen;
