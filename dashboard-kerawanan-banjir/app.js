// ---------- Konfigurasi ----------
const NAMA  = { 1: 'Rendah', 2: 'Sedang', 3: 'Tinggi' };
const WARNA = { 1: '#3288bd', 2: '#fee08b', 3: '#d53e4f' };   // Spectral: biru = aman, merah = rawan

// Keterangan kelas skor 1..5 dan bobot tiap faktor (dari tabel klasifikasi)
const KET = {
  elevasi: ['>200 mdpl', '100–200 mdpl', '50–100 mdpl', '10–50 mdpl', '<10 mdpl'],
  hujan:   ['<1.500 mm/th', '1.500–2.000 mm/th', '2.000–2.500 mm/th', '2.500–3.000 mm/th', '>3.000 mm/th'],
  jarak:   ['>100 m', '75–100 m', '50–75 m', '25–50 m', '0–25 m'],
  lc:      ['Hutan tanaman', 'Lahan kering & semak', 'Pertanian lahan kering', 'Sawah', 'Pemukiman'],
  slope:   ['>45%', '25–45%', '15–25%', '8–15%', '0–8%']
};
const BOBOT = { hujan: 30, slope: 25, elevasi: 20, jarak: 15, lc: 10 };
const fmt  = n => n.toLocaleString('id-ID', { maximumFractionDigits: 0 });
const dec  = n => n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct  = v => (v > 0 && v < 0.1) ? '<0,1%' : v.toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%';

// ---------- Peta & peta dasar ----------
const map = L.map('map');

L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);

// urutan tumpukan: raster skor (350) < masker filter (380) < poligon kerawanan (400)
map.createPane('skor').style.zIndex = 350;
map.createPane('mask').style.zIndex = 380;

// ---------- Layer raster skor (PNG hasil konversi TIFF) ----------
const rasters = {};   // id -> L.imageOverlay
SKOR.layers.forEach(l => {
  rasters[l.id] = L.imageOverlay(l.file, l.bounds, { pane: 'skor', opacity: 0.8 });
});
let skorAktif = null;

// ---------- Layer kerawanan (GeoJSON) ----------
let aktif = 'all';

function gaya(f) {
  const cocok = aktif === 'all' || aktif === f.properties.key;
  return {
    fillColor: WARNA[f.properties.kelas],
    fillOpacity: !cocok ? 0.06 : (skorAktif ? 0 : 0.7),   // saat raster aktif, poligon hanya garis tepi
    color: cocok ? '#222' : '#aaa',
    weight: cocok ? (skorAktif ? 0.5 : 0.8) : 0.3,
    opacity: skorAktif ? 0.35 : 1
  };
}
const kerawanan = L.geoJSON(GEO, {
  style: gaya,
  onEachFeature: (f, layer) => {
    const w = WILAYAH.find(x => x.key === f.properties.key);
    layer.bindTooltip(`${w.label} · kerawanan ${NAMA[f.properties.kelas].toLowerCase()}`, { sticky: true });
    layer.on('click', () => pilih(f.properties.key));
  }
}).addTo(map);
map.fitBounds(kerawanan.getBounds());

// ---------- Kontrol layer ----------
const overlay = { 'Kerawanan': kerawanan };
SKOR.layers.forEach(l => overlay[`${l.nama} (skor)`] = rasters[l.id]);
L.control.layers(null, overlay, { collapsed: false }).addTo(map);

// hanya satu raster skor aktif dalam satu waktu
map.on('overlayadd overlayremove', e => {
  const id = Object.keys(rasters).find(k => rasters[k] === e.layer);
  if (!id) { renderLegenda(); return; }
  if (e.type === 'overlayadd') {
    skorAktif = id;
    Object.keys(rasters).forEach(k => { if (k !== id) map.removeLayer(rasters[k]); });
  } else if (skorAktif === id) skorAktif = null;
  kerawanan.setStyle(gaya);
  renderLegenda();
  renderSkor();
});

// ---------- Legenda ----------
const legenda = L.control({ position: 'bottomleft' });
legenda.onAdd = () => { const d = L.DomUtil.create('div', 'leaflet-control-layers legenda'); legenda.el = d; return d; };
legenda.addTo(map);
const kotak = c => `<span style="background:${c}"></span>`;
function renderLegenda() {
  let h = '';
  if (skorAktif) {
    const nama = SKOR.layers.find(l => l.id === skorAktif).nama;
    h = `<b>${nama} (skor)</b>` + [4, 3, 2, 1, 0].map(i =>
      `<div>${kotak(SKOR.warna[i])}${i + 1} · ${KET[skorAktif][i]}</div>`).join('') +
      '<small>Merah = rawan, biru = aman</small>';
  } else if (map.hasLayer(kerawanan)) {
    h = '<b>Kelas kerawanan</b>' + [3, 2, 1].map(k => `<div>${kotak(WARNA[k])}${NAMA[k]}</div>`).join('');
  }
  legenda.el.style.display = h ? '' : 'none';
  legenda.el.innerHTML = h;
}
renderLegenda();

// ---------- Filter wilayah ----------
const sel = document.getElementById('filter');
sel.innerHTML = '<option value="all">Semua wilayah</option>' +
  [...new Set(WILAYAH.map(w => w.prov))].map(p =>
    `<optgroup label="${p}">` + WILAYAH.filter(w => w.prov === p)
      .sort((a, b) => a.label.localeCompare(b.label))
      .map(w => `<option value="${w.key}">${w.label}</option>`).join('') + '</optgroup>').join('');
sel.onchange = () => pilih(sel.value);

// Masker putih di luar wilayah terpilih, supaya raster hanya terlihat di wilayah itu
let mask = null;
function pasangMask(key) {
  if (mask) { map.removeLayer(mask); mask = null; }
  if (key === 'all') return;
  const lubang = [];
  kerawanan.eachLayer(l => {
    if (l.feature.properties.key !== key) return;
    l.feature.geometry.coordinates.forEach(poly => lubang.push(poly[0].map(c => [c[1], c[0]])));
  });
  const luar = [[-9, 104], [-9, 109], [-4, 109], [-4, 104]];
  mask = L.polygon([luar, ...lubang], { pane: 'mask', stroke: false, fillColor: '#fff', fillOpacity: 0.85, interactive: false }).addTo(map);
}

function pilih(key) {
  aktif = key;
  sel.value = key;
  kerawanan.setStyle(gaya);
  pasangMask(key);
  if (key === 'all') map.fitBounds(kerawanan.getBounds());
  else {
    const b = L.featureGroup(kerawanan.getLayers().filter(l => l.feature.properties.key === key)).getBounds();
    if (b.isValid()) map.fitBounds(b, { maxZoom: 12 });
  }
  render();
}

// ---------- Panel kanan ----------
function stack(ha) { // ha = [rendah, sedang, tinggi]
  const t = ha[0] + ha[1] + ha[2];
  return `<div class="stack">${[1, 2, 3].map((k, i) =>
    `<i style="flex:${ha[i] / t};background:${WARNA[k]}" title="${NAMA[k]} ${pct(ha[i] / t * 100)}"></i>`).join('')}</div>`;
}

function renderSkor() {
  const rata = aktif === 'all' ? SKOR.semua : SKOR.rata[aktif];
  document.getElementById('skor').innerHTML = SKOR.layers.map(l =>
    `<li data-id="${l.id}" class="${l.id === skorAktif ? 'aktif' : ''}">
      <div class="baris"><span>${l.nama} <small>· bobot ${BOBOT[l.id]}%</small></span><span>${dec(rata[l.id])}</span></div>
      <div class="bar"><i style="width:${rata[l.id] / 5 * 100}%;background:${SKOR.warna[Math.min(4, Math.round(rata[l.id]) - 1)]}"></i></div></li>`).join('');
  document.querySelectorAll('#skor li').forEach(li => li.onclick = () => {
    const r = rasters[li.dataset.id];
    map.hasLayer(r) ? map.removeLayer(r) : map.addLayer(r);
  });
}

function render() {
  let nama, sub, ha;
  if (aktif === 'all') {
    nama = 'Semua wilayah';
    sub = `${WILAYAH.length} kabupaten/kota`;
    ha = KELAS.map(k => k.ha);
  } else {
    const w = WILAYAH.find(x => x.key === aktif);
    nama = w.label; sub = w.prov; ha = [w.low, w.mod, w.high];
  }
  const t = ha[0] + ha[1] + ha[2];
  document.getElementById('judul').textContent = nama;
  document.getElementById('sub').textContent = sub;
  document.getElementById('kpi-total').textContent = fmt(t);
  document.getElementById('kpi-tinggi').textContent = pct(ha[2] / t * 100);
  document.getElementById('stack').outerHTML = stack(ha).replace('class="stack"', 'class="stack" id="stack"');
  document.getElementById('kelas').innerHTML = [1, 2, 3].map((k, i) =>
    `<li><b style="background:${WARNA[k]}"></b><span class="n">${NAMA[k]}</span><span class="v">${fmt(ha[i])} ha · ${pct(ha[i] / t * 100)}</span></li>`).join('');

  renderSkor();

  const urut = [...WILAYAH].sort((a, b) => b.pHigh - a.pHigh);
  document.getElementById('rank').innerHTML = urut.map(w =>
    `<li data-k="${w.key}" class="${w.key === aktif ? 'aktif' : ''}">
      <div class="baris"><span>${w.label}</span><span>${pct(w.pHigh)} tinggi</span></div>
      ${stack([w.low, w.mod, w.high])}</li>`).join('');
  document.querySelectorAll('#rank li').forEach(li => li.onclick = () => pilih(li.dataset.k));
}

render();
