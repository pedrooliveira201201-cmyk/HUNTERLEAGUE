/* Mapa 3D do CRM Hunter League.
   O CRM foi escrito para o Leaflet; este arquivo oferece a mesma parte da API que ele usa (L.map, L.polygon, L.marker...)
   e desenha tudo com o MapLibre: mapa inclinado que gira, prédios em 3D, células conquistadas em relevo e calor nativo.
   Coordenadas entram como no Leaflet ([lat, lng]) e o zoom também (zoom do Leaflet = zoom do MapLibre + 1). */
(function () {
'use strict';
const ml = window.maplibregl;
const ESTILO = 'https://tiles.openfreemap.org/styles/dark';
const VAZIO = { version:8, sources:{}, layers:[{ id:'background', type:'background', paint:{ 'background-color':'#06090B' } }] };
const DZ = 1;
const cel = () => matchMedia('(max-width:900px)').matches;
const ll = p => Array.isArray(p) ? [+p[1], +p[0]] : [+p.lng, +p.lat];
const prof = x => Array.isArray(x) ? 1 + prof(x[0]) : 0;            /* [lat,lng]=1, anel=2, polígono=3, vários=4 */
const area = r => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return s; };
const fecha = r => { const a = r[0], b = r[r.length - 1]; return a[0] !== b[0] || a[1] !== b[1] ? r.concat([a]) : r; };
/* qualquer formato de polígono do Leaflet vira MultiPolygon do GeoJSON (contorno num sentido, buracos no outro) */
function multi(geo) {
 const d = prof(geo); if (d < 2) return [];
 const m = d === 2 ? [[geo]] : d === 3 ? [geo] : geo;
 return m.map(pol => pol.filter(r => r && r.length >= 3).map((r, i) => { let g = fecha(r.map(ll)); if ((i === 0) !== (area(g) > 0)) g = g.slice().reverse(); return g; })).filter(p => p.length);
}
const achata = geo => { const d = prof(geo); return d === 1 ? [geo] : geo.flatMap(achata); };
function circulo(c, m, n = 48) {   /* círculo em metros vira polígono */
 const [la, lo] = [+c[0], +c[1]], r = [], dy = m / 111320, dx = m / (111320 * Math.cos(la * Math.PI / 180));
 for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI; r.push([la + Math.sin(a) * dy, lo + Math.cos(a) * dx]); }
 return r;
}

class Limites {
 constructor(pts) { this.s = 90; this.n = -90; this.w = 180; this.e = -180; for (const p of pts || []) this.extend(p); }
 extend(p) { const [x, y] = ll(p); if (!isFinite(x) || !isFinite(y)) return this; this.s = Math.min(this.s, y); this.n = Math.max(this.n, y); this.w = Math.min(this.w, x); this.e = Math.max(this.e, x); return this; }
 isValid() { return this.s <= this.n && this.w <= this.e; }
 contains(p) { const [x, y] = ll(p); return y >= this.s && y <= this.n && x >= this.w && x <= this.e; }
}

class Vetor {
 constructor(tipo, geo, o) { this.tipo = tipo; this.geo = geo; this.o = Object.assign({}, o || {}); this.tip = null; this.cli = null; this.dono = null; }
 bindTooltip(h) { this.tip = h; return this; }
 on(ev, fn) { if (ev === 'click') this.cli = fn; return this; }
 addTo(x) { (x instanceof Grupo ? x : x._solto).add(this); return this; }
 remove() { if (this.dono) this.dono.del(this); }
 getBounds() { return new Limites(this.tipo === 'circ' ? [this.geo] : achata(this.geo)); }
}

class Marca {
 constructor(p, o) { this.p = p; this.o = o || {}; this.m = null; this.tip = null; this.cli = null; }
 bindTooltip(h) { this.tip = h; return this; }
 on(ev, fn) { if (ev === 'click') this.cli = fn; return this; }
 addTo(x) { const mapa = x instanceof Grupo ? x.mapa : x; if (x instanceof Grupo) x.marcas.add(this); this.cria(mapa); return this; }
 cria(mapa) {
  const ic = this.o.icon || {}, sz = ic.iconSize, el = document.createElement('div');
  el.style.width = sz ? sz[0] + 'px' : '0'; el.style.height = sz ? sz[1] + 'px' : '0'; el.innerHTML = ic.html || '';
  let anchor = 'center', offset = [0, 0];
  if (ic.iconAnchor) { anchor = 'top-left'; offset = [-ic.iconAnchor[0], -ic.iconAnchor[1]]; } else if (!sz) anchor = 'top-left';
  el.style.zIndex = String(Math.max(1, 1000 + (this.o.zIndexOffset || 0)));
  if (this.o.interactive === false) el.style.pointerEvents = 'none';
  else { el.style.cursor = 'pointer';
   el.addEventListener('click', ev => { if (mapa._mira()) return; ev.stopPropagation(); mapa._semDica(); if (this.cli) this.cli(ev); });
   if (this.tip) { el.addEventListener('mouseenter', () => mapa._dica(this.tip, ll(this.p), sz ? sz[1] / 2 + 4 : 14)); el.addEventListener('mouseleave', () => mapa._semDica()); } }
  this.m = new ml.Marker({ element:el, anchor, offset }).setLngLat(ll(this.p)).addTo(mapa.ml);
 }
 remove() { if (this.m) { this.m.remove(); this.m = null; } }
}

let seq = 0;
class Grupo {
 constructor(o) { this.id = 'hl' + (++seq); this.o = o || {}; this.vets = []; this.marcas = new Set(); this.mapa = null; this.ag = false; }
 addTo(mapa) { this.mapa = mapa; mapa._grupos.push(this); if (mapa._ok) { mapa._camadas(this); this.sujo(); } return this; }
 add(v) { v.dono = this; this.vets.push(v); this.sujo(); }
 del(v) { this.vets = this.vets.filter(x => x !== v); this.sujo(); }
 clearLayers() { this.vets.length = 0; for (const m of this.marcas) m.remove(); this.marcas.clear(); this.sujo(); return this; }
 sujo() { if (!this.mapa || this.ag) return; this.ag = true; queueMicrotask(() => { this.ag = false; if (this.mapa._ok) this.mapa._pinta(this); }); }
}

/* deixa o mapa escuro do OpenFreeMap no tom do app e põe os prédios em pé */
function preparaEstilo(m) {
 const pinta = (id, k, v) => { if (m.getLayer(id)) try { m.setPaintProperty(id, k, v); } catch (e) {} };
 pinta('background', 'background-color', '#06090B');
 pinta('water', 'fill-color', '#0A161B');
 pinta('landuse_residential', 'fill-color', '#0A1013');
 pinta('landuse_park', 'fill-color', '#0B1612'); pinta('landcover_wood', 'fill-color', '#0B1612');
 pinta('highway_minor', 'line-color', '#1A262C');
 pinta('highway_major_casing', 'line-color', 'rgba(70,98,108,.55)'); pinta('highway_major_inner', 'line-color', '#1F2F37');
 pinta('highway_motorway_casing', 'line-color', 'rgba(70,98,108,.6)'); pinta('highway_motorway_inner', 'line-color', '#243740');
 pinta('highway_name_other', 'text-color', '#6F7E86'); pinta('highway_name_motorway', 'text-color', '#7E8A92');
 for (const id of ['place_suburb', 'place_village', 'place_town', 'place_city', 'place_other']) pinta(id, 'text-color', '#8A959C');
 if (m.getSource('openmaptiles') && !m.getLayer('predios3d')) {
  if (m.getLayer('building')) m.setLayerZoomRange('building', 0, 14.2);
  m.addLayer({ id:'predios3d', type:'fill-extrusion', source:'openmaptiles', 'source-layer':'building', minzoom:14,
   paint:{ 'fill-extrusion-color':['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, '#0F1A1F', 12, '#132830', 40, '#1B3B47'],
    'fill-extrusion-height':['interpolate', ['linear'], ['zoom'], 14, 0, 15.2, ['coalesce', ['get', 'render_height'], 6]],
    'fill-extrusion-base':['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity':.9, 'fill-extrusion-vertical-gradient':true } });
 }
 if (!m.getLayer('predios3d')) m.addLayer({ id:'predios3d', type:'background', paint:{ 'background-opacity':0 } });   /* marcador de ordem */
 try { m.setLight({ anchor:'viewport', color:'#CFFBFF', intensity:.32, position:[1.3, 200, 35] }); } catch (e) {}
 try { if (m.setSky) m.setSky({ 'sky-color':'#050607', 'horizon-color':'#0B2630', 'fog-color':'#06090B', 'sky-horizon-blend':.7, 'horizon-fog-blend':.6, 'fog-ground-blend':.35 }); } catch (e) {}
}

/* botão 3D / 2D */
class Ctrl3D {
 constructor(mapa) { this.mapa = mapa; }
 onAdd(m) {
  const d = document.createElement('div'); d.className = 'maplibregl-ctrl maplibregl-ctrl-group ctrl3d';
  const b = document.createElement('button'); b.type = 'button'; b.title = 'Alternar mapa 3D e 2D';
  const atual = () => { b.textContent = m.getPitch() > 5 ? '2D' : '3D'; };
  b.onclick = () => { const em3d = m.getPitch() > 5; m.easeTo({ pitch:em3d ? 0 : (cel() ? 50 : 58), bearing:em3d ? 0 : -14, duration:700 }); };
  m.on('pitchend', atual); atual(); d.appendChild(b); return d;
 }
 onRemove() {}
}

class Mapa {
 constructor(id) {
  this._grupos = []; this._ok = false; this._fila = []; window.__mapa = this;
  const pitch = cel() ? 48 : 55;
  this.ml = new ml.Map({ container:id, style:ESTILO, center:[-48.1875, -18.6475], zoom:13, pitch, bearing:-14, maxPitch:70, maxZoom:18.6,
   attributionControl:{ compact:true }, dragRotate:true, touchPitch:true, pitchWithRotate:true, fadeDuration:150 });
  this._solto = new Grupo(); this._solto.addTo(this);
  this._pop = new ml.Popup({ closeButton:false, closeOnClick:false, className:'dica3d', maxWidth:'300px', offset:14 });
  const pronto = () => { if (this._ok) return; preparaEstilo(this.ml); this._ok = true;
   for (const g of this._grupos) { this._camadas(g); this._pinta(g); }
   this._camCalor(); if (this._calor) this.calor(this._calor);
   for (const f of this._fila.splice(0)) f(); };
  this.ml.on('load', pronto);
  /* sem internet para o estilo (ou bloqueado): segue com fundo liso, sem travar o CRM */
  let estiloOk = false, reserva = null; this.erros = [];
  const semEstilo = () => { if (this._ok || estiloOk) return; clearTimeout(reserva); estiloOk = true; this.ml.setStyle(VAZIO); this.ml.once('styledata', pronto); };
  this.ml.once('styledata', () => { estiloOk = true; });
  reserva = setTimeout(semEstilo, 12000);
  /* só desiste do mapa de fundo se o próprio estilo não carregou (erro de bloco ou de ícone não conta) */
  this.ml.on('error', ev => { this.erros.push(String(ev && ev.error && ev.error.message || ev)); if (!estiloOk) semEstilo(); });
  /* dica ao passar o mouse e clique nos desenhos */
  this.ml.on('mousemove', e => { if (!this._ok) return; const f = this._acha(e.point);
   this.ml.getCanvas().style.cursor = f ? 'pointer' : '';
   if (f && f.v.tip) this._dica(f.v.tip, e.lngLat, 0); else if (!this._dicaMarca) this._pop.remove(); });
  this.ml.on('mouseout', () => this._semDica());
  /* marcando ponto ou desenhando região (cursor em cruz): o clique é só do mapa */
  this.ml.on('click', e => { if (this._mira()) return; const f = this._acha(e.point); if (f && f.v.cli) f.v.cli({ latlng:e.lngLat }); });
 }
 _mira() { return this.ml.getCanvasContainer().style.cursor === 'crosshair'; }
 _interativas() { const l = []; for (const g of this._grupos) for (const s of ['circ', 'line', 'glow', 'dash', 'fill', 'ext']) if (this.ml.getLayer(g.id + '-' + s)) l.push(g.id + '-' + s); return l; }
 _acha(pt) {
  const fs = this.ml.queryRenderedFeatures([[pt.x - 3, pt.y - 3], [pt.x + 3, pt.y + 3]], { layers:this._interativas(), filter:['==', ['get', 'it'], 1] });
  for (const f of fs) { const g = this._grupos.find(x => x.id === f.properties.g), v = g && g.vets[f.properties.i]; if (v) return { v, f }; }
  return null;
 }
 _dica(html, lngLat, dy) { this._dicaMarca = !!dy; this._pop.setOffset(dy ? [0, -dy] : 14).setLngLat(lngLat).setHTML(html).addTo(this.ml); }
 _semDica() { this._dicaMarca = false; this._pop.remove(); }
 _camadas(g) {
  const m = this.ml, id = g.id; if (m.getSource(id)) return;
  m.addSource(id, { type:'geojson', data:{ type:'FeatureCollection', features:[] }, tolerance:.2 });
  const k = v => ['==', ['get', 'k'], v];
  m.addLayer({ id:id + '-fill', type:'fill', source:id, filter:k('f'), paint:{ 'fill-color':['get', 'fc'], 'fill-opacity':['get', 'fo'], 'fill-antialias':false } }, 'predios3d');
  if (g.o.extrusao) m.addLayer({ id:id + '-ext', type:'fill-extrusion', source:id, filter:k('x'),
   paint:{ 'fill-extrusion-color':['get', 'fc'], 'fill-extrusion-height':['interpolate', ['linear'], ['zoom'], 11, 0, 12.4, ['get', 'h'], 13.6, ['get', 'h'], 14.6, 0], 'fill-extrusion-base':0, 'fill-extrusion-opacity':['interpolate', ['linear'], ['zoom'], 11, 0, 12, .34, 13.8, .34, 14.6, 0], 'fill-extrusion-vertical-gradient':true } });
  const linha = (s, f, extra) => m.addLayer({ id:id + '-' + s, type:'line', source:id, filter:k(f), layout:{ 'line-join':'round', 'line-cap':'round' },
   paint:Object.assign({ 'line-color':['get', 'lc'], 'line-width':['get', 'lw'], 'line-opacity':['get', 'lo'] }, extra || {}) });
  linha('glow', 'g', { 'line-blur':['get', 'lb'] }); linha('line', 'l'); linha('dash', 'd', { 'line-dasharray':[2, 2.6] });
  m.addLayer({ id:id + '-circ', type:'circle', source:id, filter:k('c'), paint:{ 'circle-radius':['get', 'r'], 'circle-color':['get', 'fc'], 'circle-opacity':['get', 'fo'],
   'circle-stroke-color':['get', 'sc'], 'circle-stroke-width':['get', 'sw'], 'circle-stroke-opacity':['get', 'so'], 'circle-pitch-alignment':'viewport' } });
 }
 _pinta(g) {
  const src = this.ml.getSource(g.id); if (!src) return;
  const fs = [], ext = !!g.o.extrusao;
  g.vets.forEach((v, i) => {
   const o = v.o, it = o.interactive !== false && (v.tip || v.cli) ? 1 : 0, cor = o.color || '#3388ff', w = o.weight != null ? o.weight : 3;
   const base = { g:g.id, i, it };
   const traco = linhas => { if (o.stroke === false || w <= 0 || !linhas.length) return;
    fs.push({ type:'Feature', geometry:{ type:'MultiLineString', coordinates:linhas }, properties:Object.assign({ k:o.dashArray ? 'd' : w >= 6 ? 'g' : 'l', lc:cor, lw:w, lo:o.opacity != null ? o.opacity : 1, lb:w >= 6 ? w * .55 : 0 }, base) }); };
   if (v.tipo === 'circ') {
    fs.push({ type:'Feature', geometry:{ type:'Point', coordinates:ll(v.geo) }, properties:Object.assign({ k:'c', r:o.radius || 10, fc:o.fillColor || cor, fo:o.fill === false ? 0 : (o.fillOpacity != null ? o.fillOpacity : .2),
     sc:cor, sw:o.stroke === false ? 0 : w, so:o.opacity != null ? o.opacity : 1 }, base) });
    return;
   }
   if (v.tipo === 'linha') { const c = v.geo.map(ll); if (c.length > 1) traco([c]); return; }
   const geo = v.tipo === 'circulo' ? circulo(v.geo, o.radius || 10) : v.geo, mp = multi(geo);
   if (!mp.length) { const c = achata(geo).map(ll); if (c.length > 1) traco([c]); return; }
   const fo = o.fillOpacity != null ? o.fillOpacity : .2;
   if (o.fill !== false) fs.push({ type:'Feature', geometry:{ type:'MultiPolygon', coordinates:mp }, properties:Object.assign({ k:'f', fc:o.fillColor || cor, fo:ext && o.altura ? fo * .6 : fo }, base) });
   if (o.fill !== false && ext && o.altura) fs.push({ type:'Feature', geometry:{ type:'MultiPolygon', coordinates:mp }, properties:Object.assign({ k:'x', fc:o.fillColor || cor, h:o.altura }, base) });   /* de perto vira chão aceso; de longe, um bloco em pé */
   traco(mp.flat());
  });
  src.setData({ type:'FeatureCollection', features:fs });
 }
 /* calor nativo (afastado): conquistados em ciano, o resto em laranja */
 _camCalor() {
  const m = this.ml; if (m.getSource('calor')) return;
  m.addSource('calor', { type:'geojson', data:{ type:'FeatureCollection', features:[] } });
  const cam = (id, c, cores) => m.addLayer({ id, type:'heatmap', source:'calor', maxzoom:13.6, filter:['==', ['get', 'c'], c], paint:{
   'heatmap-weight':1, 'heatmap-intensity':['interpolate', ['linear'], ['zoom'], 10, .6, 13.5, 1.4],
   'heatmap-radius':['interpolate', ['linear'], ['zoom'], 10, 10, 13.5, 34], 'heatmap-opacity':['interpolate', ['linear'], ['zoom'], 12.8, .85, 13.6, 0],
   'heatmap-color':['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)'].concat(cores) } }, 'predios3d');
  cam('calor-o', 0, [.2, 'rgba(255,138,61,.25)', .5, 'rgba(255,138,61,.55)', .8, 'rgba(255,181,71,.8)', 1, 'rgba(255,220,140,.95)']);
  cam('calor-c', 1, [.2, 'rgba(25,247,255,.25)', .5, 'rgba(25,247,255,.55)', .8, 'rgba(120,250,255,.8)', 1, 'rgba(230,255,255,.95)']);
 }
 calor(pts) {   /* pts: [[lat, lng, conquistado 0/1], ...] */
  this._calor = pts; if (!this._ok) return;
  this.ml.getSource('calor').setData({ type:'FeatureCollection', features:pts.map(p => ({ type:'Feature', geometry:{ type:'Point', coordinates:[+p[1], +p[0]] }, properties:{ c:p[2] ? 1 : 0 } })) });
 }
 /* ---------- a parte do Leaflet que o CRM usa ---------- */
 setView(p, z, o) { this.ml.easeTo({ center:ll(p), zoom:z != null ? z - DZ : this.ml.getZoom(), duration:o && o.animate === false ? 0 : 650 }); return this; }
 getZoom() { return this.ml.getZoom() + DZ; }
 getCenter() { const c = this.ml.getCenter(); return { lat:c.lat, lng:c.lng }; }
 getBounds() { const b = this.ml.getBounds(); return new Limites([[b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]]); }
 fitBounds(b, o) {
  o = o || {}; if (!(b instanceof Limites)) b = new Limites(achata(b)); if (!b.isValid()) return this;
  let pad = { top:40, bottom:40, left:40, right:40 };
  if (o.padding) pad = { top:o.padding[1], bottom:o.padding[1], left:o.padding[0], right:o.padding[0] };
  if (o.paddingTopLeft || o.paddingBottomRight) { const a = o.paddingTopLeft || [0, 0], z = o.paddingBottomRight || [0, 0]; pad = { left:a[0], top:a[1], right:z[0], bottom:z[1] }; }
  const W = this.ml.getContainer().clientWidth, H = this.ml.getContainer().clientHeight;
  if (pad.left + pad.right > W - 40) pad.left = pad.right = 10; if (pad.top + pad.bottom > H - 40) pad.top = pad.bottom = 10;
  /* enquadra como se estivesse de cima e mantém a inclinação (o cálculo inclinado do MapLibre afasta demais no celular) */
  const max = o.maxZoom ? o.maxZoom - DZ : 17.6, cam = this.ml.cameraForBounds([[b.w, b.s], [b.e, b.n]], { padding:pad, bearing:this.ml.getBearing() });
  if (cam) this.ml.easeTo({ center:cam.center, zoom:Math.min(cam.zoom + (this.ml.getPitch() > 5 ? .3 : 0), max), pitch:this.ml.getPitch(), bearing:this.ml.getBearing(), duration:700 });
  return this;
 }
 project(p) { return this.ml.project(ll(p)); }
 on(ev, fn) {
  if (ev === 'click') this.ml.on('click', e => fn({ latlng:{ lat:e.lngLat.lat, lng:e.lngLat.lng } }));
  else this.ml.on(ev, fn);
  return this;
 }
 whenReady(fn) { this._ok ? fn() : this._fila.push(fn); return this; }
 createPane() { return { style:{} }; }
 getContainer() { return this.ml.getCanvasContainer(); }
 invalidateSize() { this.ml.resize(); return this; }
 removeLayer(x) { if (x && x.remove) x.remove(); return this; }
}

window.L = {
 map:(id) => new Mapa(id),
 control:{ zoom:() => ({ addTo:m => { m.ml.addControl(new ml.NavigationControl({ visualizePitch:true, showCompass:true }), 'top-right'); m.ml.addControl(new Ctrl3D(m), 'top-right'); return m; } }) },
 tileLayer:() => ({ addTo:m => m }),
 canvas:() => ({}),
 layerGroup:o => new Grupo(o),
 polygon:(geo, o) => new Vetor('poly', geo, o),
 polyline:(geo, o) => new Vetor('linha', geo, o),
 circleMarker:(p, o) => new Vetor('circ', p, o),
 circle:(p, o) => new Vetor('circulo', p, o),
 marker:(p, o) => new Marca(p, o),
 divIcon:o => o,
 latLngBounds:pts => new Limites(pts),
};
})();
