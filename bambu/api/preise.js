// Ruft die Produktseiten aus Frankfurt ab. GitHub-Server stehen in den USA und
// bekaemen den US-Shop zu sehen. Eine Stunde Cache, damit der Shop geschont wird.
const { auswerten } = require("../lib/shop.js");
const einstellungen = require("../einstellungen.json");
const warte = ms => new Promise(r => setTimeout(r, ms));

module.exports = async (req, res) => {
  const sorten = [], fehler = [];
  for (const [i, slug] of einstellungen.produkte.entries()) {
    if (i) await warte(700);
    try {
      const r = await fetch("https://eu.store.bambulab.com/de/products/" + slug, {
        headers: { "User-Agent": "preistracker-privat/1.0", "Accept-Language": "de-DE,de;q=0.9" },
        signal: AbortSignal.timeout(15000),
      });
      if (r.status === 403 || r.status === 429) { fehler.push(slug + ": gesperrt (HTTP " + r.status + ")"); break; }
      if (!r.ok) throw new Error("HTTP " + r.status);
      const ziel = new URL(r.url);
      if (ziel.host !== "eu.store.bambulab.com") throw new Error("Umleitung in anderen Shop: " + ziel.host);
      if (!ziel.pathname.endsWith("/" + slug)) throw new Error("Produkt umgezogen nach " + ziel.pathname);
      sorten.push(...auswerten(await r.text(), slug, einstellungen));
    } catch (e) {
      fehler.push(slug + ": " + e.message);
    }
  }
  res.setHeader("Cache-Control", sorten.length ? "public, s-maxage=3600" : "no-store");
  res.status(sorten.length ? 200 : 502).json({ zeit: new Date().toISOString(), sorten, fehler });
};
