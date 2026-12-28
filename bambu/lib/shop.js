// Liest Preise aus einer Produktseite des Bambu-Lab-EU-Shops und bewertet sie.
// Quelle sind zwei Bloecke im HTML: JSON-LD (Name, Preis, Verfuegbarkeit je Farbe)
// und die Next.js-Daten (Mengenstaffel je Farbe: "gradientDiscountSkus").

function jsonLd(html) {
  const m = html.match(/<script id="product-jsonld"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("Produktdaten (JSON-LD) nicht gefunden");
  return JSON.parse(m[1]);
}

// Next.js-Datenstrom in Zeilen "id:wert" zerlegen. Textzeilen ("T<laenge>,") sind laengenbasiert.
function flugdaten(html) {
  let strom = "";
  for (const m of html.matchAll(/<script>self\.__next_f\.push\((\[1,[\s\S]*?\])\)<\/script>/g)) {
    try { strom += JSON.parse(m[1])[1]; } catch (e) { /* unbekannter Block: ueberspringen */ }
  }
  const b = Buffer.from(strom, "utf8");
  const zeilen = new Map();
  let i = 0;
  while (i < b.length) {
    const dp = b.indexOf(58, i); // ":"
    if (dp < 0) break;
    const id = b.toString("utf8", i, dp).trim();
    if (b[dp + 1] === 84) { // "T"
      const komma = b.indexOf(44, dp);
      const laenge = parseInt(b.toString("utf8", dp + 2, komma), 16);
      if (komma < 0 || Number.isNaN(laenge)) break;
      i = komma + 1 + laenge;
      continue;
    }
    let ende = b.indexOf(10, dp);
    if (ende < 0) ende = b.length;
    try { zeilen.set(id, JSON.parse(b.toString("utf8", dp + 1, ende))); } catch (e) { /* kein JSON (Import-Zeile) */ }
    i = ende + 1;
  }
  return zeilen;
}

function staffeln(html) {
  const zeilen = flugdaten(html);
  const aufloesen = w => (typeof w === "string" && /^\$[0-9a-f]+$/.test(w) ? zeilen.get(w.slice(1)) : w);
  const ergebnis = new Map();
  const besuche = w => {
    if (!w || typeof w !== "object") return;
    if (!Array.isArray(w) && "gradientDiscountSkus" in w && w.id) {
      const liste = (aufloesen(w.gradientDiscountSkus) || [])
        .map(aufloesen)
        .filter(s => s && s.gradientDiscountPrice > 0 && s.thresholdValue > 0)
        .map(s => ({ ab: Number(s.thresholdValue), preis: runden(s.gradientDiscountPrice) }))
        .sort((x, y) => x.ab - y.ab);
      ergebnis.set(String(w.id), { staffel: liste, sofort: Number(w.discountPrice) || null });
    }
    for (const v of Object.values(w)) besuche(v);
  };
  for (const w of zeilen.values()) besuche(w);
  return ergebnis;
}

const runden = x => Math.round(Number(x) * 100) / 100;

function varianten(html) {
  const ld = jsonLd(html);
  const st = staffeln(html);
  return {
    name: ld.name,
    varianten: (ld.hasVariant || []).map(v => {
      const teile = v.name.replace(ld.name + " - ", "").split(" / ").map(s => s.trim());
      const extra = st.get(String(v.sku));
      const preis = Number(v.offers.price);
      const strich = Number(v.offers.priceSpecification && v.offers.priceSpecification.price) || preis;
      return {
        sku: String(v.sku),
        farbe: (teile[0] || "").replace(/\s*\(\d+\)$/, ""),
        typ: /refill|nachf/i.test(v.name) ? "Refill" : "mit Spule",
        kilo: /(^|\D)1\s*kg/i.test(teile[teile.length - 1] || ""),
        lager: /InStock/.test(v.offers.availability || ""),
        normal: Math.max(strich, preis),
        einzel: runden(extra && extra.sofort ? Math.min(preis, extra.sofort) : preis),
        staffel: extra ? extra.staffel : null,
      };
    }),
  };
}

const preisBei = (v, menge) =>
  Math.min(v.einzel, ...(v.staffel || []).filter(s => s.ab <= menge).map(s => s.preis));

const stufe = (preis, e) => (preis <= e.sehrGutBis ? "sehr gut" : preis <= e.gutBis ? "gut" : "normal");

// Je Sorte und Typ: Was kostet eine Rolle, wenn man e.rollen VERSCHIEDENE Farben kauft?
// Es zaehlt der Preis, zu dem mindestens so viele Farben lieferbar sind.
function auswerten(html, slug, e) {
  const p = varianten(html);
  const gruppen = [];
  for (const typ of ["Refill", "mit Spule"]) {
    const da = p.varianten
      .filter(v => v.typ === typ && v.kilo && v.lager && v.einzel > 0)
      .map(v => ({ ...v, preis: preisBei(v, e.rollen) }))
      .sort((a, b) => a.preis - b.preis);
    if (da.length < e.rollen) continue;
    const preis = da[e.rollen - 1].preis;
    const passend = da.filter(v => v.preis <= preis);
    const muster = passend[passend.length - 1];
    gruppen.push({
      id: slug + "|" + typ,
      name: p.name,
      typ,
      preis,
      normal: muster.normal,
      stufe: stufe(preis, e),
      farben: [...new Set(passend.map(v => v.farbe))],
      staffel: muster.staffel || [],
      staffelGelesen: muster.staffel !== null,
      url: "https://eu.store.bambulab.com/de/products/" + slug,
    });
  }
  if (!gruppen.length) throw new Error("keine lieferbaren 1-kg-Rollen gefunden");
  if (gruppen.some(g => !g.staffelGelesen)) throw new Error("Mengenstaffel nicht lesbar");
  return gruppen;
}

module.exports = { auswerten, varianten, preisBei, stufe };
