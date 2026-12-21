// Vorfilter fuer den Preistracker: liest Kleinanzeigen-Suchseiten ohne KI,
// schreibt Bestpreise in preise.json und gibt nur Knaller-Kandidaten aus.
// Aufruf: node vorfilter.js   (Node 18+, keine Abhaengigkeiten)
const fs = require("fs");

const DATEI = __dirname + "/preise.json";
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const BASIS = "https://www.kleinanzeigen.de";

const SUCHEN = [
  ["pi", "/s-sortierung:preis/raspberry-pi-5-16gb/k0"],
  ["pi", "/s-sortierung:preis/raspberry-pi-5-8gb/k0"],
  ["pi", "/s-sortierung:preis/raspberry-pi-5-nvme/k0"],
  ["pi", "/s-sortierung:preis/raspberry-pi-5-ssd/k0"],
  ["ssd", "/s-sortierung:preis/ssd-2230-512gb/k0"],
  ["ssd", "/s-sortierung:preis/ssd-2230-1tb/k0"],
  ["ssd", "/s-sortierung:preis/ssd-2242-512gb/k0"],
  ["ssd", "/s-sortierung:preis/steam-deck-ssd/k0"],
];

// Knaller-Schwelle (inkl. Versand) und Scam-Untergrenze
const KNALLER = { "pi5-16gb": 170, "pi5-8gb-set": 165, "pi5-8gb": 130, "ssd2230-1tb": 100, "ssd2230-512": 40 };
const UNTERGRENZE = { "pi5-16gb": 140, "pi5-8gb-set": 130, "pi5-8gb": 100, "ssd2230-1tb": 60, "ssd2230-512": 25 };
const VERSAND = { pi: 6, ssd: 5 };

const jetzt = new Date();
const berlin = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" }).format(jetzt);

function entities(s) {
  return s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

function parse(html) {
  const ads = [];
  const teile = html.split(/<article /).slice(1);
  for (const t of teile) {
    const id = (t.match(/data-adid="(\d+)"/) || [])[1];
    const href = (t.match(/data-href="([^"]+)"/) || [])[1];
    if (!id || !href) continue;
    const body = t.slice(0, t.indexOf("</article>") > 0 ? t.indexOf("</article>") : undefined);
    let titel = "", text = "";
    const ld = body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    if (ld) { try { const j = JSON.parse(ld[1]); titel = j.title || ""; text = j.description || ""; } catch (e) {} }
    if (!titel) titel = entities(((body.match(/<h3[^>]*>[\s\S]*?<a[^>]*>([^<]*)<\/a>/) || [])[1] || "").trim());
    const spans = [...body.matchAll(/<span[^>]*>([^<]+)<\/span>/g)].map(m => entities(m[1].trim()));
    const ort = spans[0] || "";
    const preisTxt = entities(((body.match(/<p class="[^"]*text-title3 font-strong[^"]*">([^<]*)<\/p>/) || [])[1] || "").trim());
    const versand = /Versand möglich/.test(body);
    const nurAbholung = /Nur Abholung/.test(body);
    ads.push({ id, url: BASIS + href, titel: entities(titel), text: entities(text), ort, preisTxt, versand, nurAbholung });
  }
  return ads;
}

function preisZahl(s) {
  const m = s.replace(/\./g, "").match(/(\d+(?:,\d+)?)\s*€/);
  return m ? parseFloat(m[1].replace(",", ".")) : null;
}

function produkt(typ, ad) {
  const t = ad.titel.toLowerCase();
  const alles = (ad.titel + " " + ad.text).toLowerCase();
  if (/\bsuche\b|defekt|bastler|ersatzteil/.test(t)) return null;
  if (typ === "pi") {
    if (!/pi\s*5|pi5/.test(t)) return null;
    if (/\bcm5\b|compute module|pi\s*500|pi500|\b[124]\s*gb\b/.test(t) && !/\b(8|16)\s*gb\b/.test(t)) return null;
    const ram = /\b(8|16)\s*gb\b/.test(t);
    if (!ram && /gehäuse|case|netzteil|kühler|lüfter|cooler|\bhat\b|hatdrive|adapter|shield|\bbase\b|kabel|halter|x1001|x1002/.test(t)) return null;
    if (/16\s*gb/.test(t)) return "pi5-16gb";
    const ssd = /nvme|ssd/.test(alles) && /(lüfter|kühler|cooler|fan|argon|pironman)/.test(alles);
    if (/8\s*gb/.test(t)) return ssd ? "pi5-8gb-set" : "pi5-8gb";
    return ssd ? "pi5-8gb-set" : "pi5-8gb"; // RAM unklar -> streng (8-GB-Schwellen)
  }
  if (/2280|sata|msata/.test(t)) return null;
  if (!/nvme|2230|2242|steam\s*deck|pcie/.test(alles)) return null;
  if (/1\s*tb|1000\s*gb|1024\s*gb/.test(t)) return "ssd2230-1tb";
  if (/512\s*gb/.test(t)) return "ssd2230-512";
  return null;
}

function zustand(ad) {
  return /\bovp\b|originalverpackt|unbenutzt|ungeöffnet|\bneu\b|neuwertig/i.test(ad.titel + " " + ad.text) ? "neu" : "gebraucht";
}

function ffVerdacht(ad) {
  return /f\s*&\s*f|freunde|friends|familie|überweisung|vorkasse|western union|krypto|bitcoin|whatsapp|telegram/i.test(ad.text + " " + ad.titel);
}

const warte = ms => new Promise(r => setTimeout(r, ms));

// Langsam und hoeflich abrufen: Pause zwischen den Seiten, bei 403/429/5xx
// ein einziger zweiter Versuch nach einer laengeren Pause. Keine Tarnung,
// keine Proxys: blockt die Seite weiter, wird das gemeldet statt umgangen.
async function holen(pfad) {
  for (let versuch = 1; ; versuch++) {
    let r;
    try {
      r = await fetch(BASIS + pfad, { headers: { "User-Agent": UA, "Accept-Language": "de-DE,de;q=0.9" }, signal: AbortSignal.timeout(20000) });
    } catch (e) {
      if (versuch < 2) { await warte(15000); continue; }
      throw new Error("Netzwerk: " + e.message);
    }
    if (r.ok) return r.text();
    if (versuch < 2 && (r.status === 403 || r.status === 429 || r.status >= 500)) { await warte(30000); continue; }
    throw new Error("HTTP " + r.status);
  }
}

const arg = process.argv.slice(2);
if (arg[0] === "--gemeldet" || arg[0] === "--geprueft") {
  const d = JSON.parse(fs.readFileSync(DATEI, "utf8"));
  const [modus, url, preis, info] = arg;
  const e = { url, preis: parseFloat(preis), datum: berlin.slice(0, 10) };
  if (modus === "--gemeldet") { e.stufe = "knaller"; d.gemeldet.push(e); }
  else { e.ergebnis = info || ""; (d.geprueft = d.geprueft || []).push(e); }
  fs.writeFileSync(DATEI, JSON.stringify(d, null, 1) + "\n");
  console.log("OK " + modus);
  process.exit(0);
}

(async () => {
  const daten = JSON.parse(fs.readFileSync(DATEI, "utf8"));
  daten.geprueft = daten.geprueft || [];
  const gesehen = new Map();
  const fehler = [];
  for (const [i, [typ, pfad]] of SUCHEN.entries()) {
    if (i > 0) await warte(4000 + Math.random() * 4000);
    try {
      for (const ad of parse(await holen(pfad))) if (!gesehen.has(ad.id)) gesehen.set(ad.id, { typ, ad });
    } catch (e) {
      fehler.push(pfad + " (" + e.message + ")");
      // Die ersten beiden Suchen gesperrt: der Rest ist es fast sicher auch, also aufhoeren
      if (fehler.length === 2 && i === 1) {
        for (const [, rest] of SUCHEN.slice(2)) fehler.push(rest + " (uebersprungen)");
        break;
      }
    }
  }

  const kandidaten = [], aussortiert = [], best = {};
  for (const { typ, ad } of gesehen.values()) {
    const p = produkt(typ, ad);
    const basis = preisZahl(ad.preisTxt);
    if (!p || basis === null || basis < 5) continue;
    if (typ === "pi" && basis < 60) continue; // so billig gibt es keinen Pi 5 8/16 GB: Zubehoer
    const versand = ad.versand ? VERSAND[typ] : 0;
    const preis = Math.round((basis + versand) * 100) / 100;
    const z = zustand(ad);
    const key = p + "|" + z;
    if (!best[key] || preis < best[key].preis) best[key] = { produkt: p, zustand: z, preis, ad };
    if (preis > KNALLER[p]) continue;
    const grenze = UNTERGRENZE[p] + (z === "neu" ? 15 : 0);
    let grund = null;
    if (preis < grenze) grund = "Preis unrealistisch";
    else if (ffVerdacht(ad)) grund = "F&F/Ueberweisung/Messenger";
    if (grund) { aussortiert.push({ p, preis, url: ad.url, grund }); continue; }
    const schonGemeldet = daten.gemeldet.some(g => g.url === ad.url && preis > g.preis - 10);
    const schonGeprueft = daten.geprueft.some(g => g.url === ad.url && preis >= g.preis);
    if (schonGemeldet || schonGeprueft) continue;
    kandidaten.push({ produkt: p, zustand: z, preis, basis, versand: ad.versand ? "ja (+" + versand + " geschaetzt)" : "nur Abholung", ort: ad.ort, titel: ad.titel, url: ad.url });
  }

  // Bestpreise nur schreiben, wenn sich Preis oder URL geaendert hat
  let geaendert = false;
  for (const b of Object.values(best)) {
    const letzte = [...daten.verlauf].reverse().find(v => v.produkt === b.produkt && v.zustand === b.zustand && !/\(scam/.test(v.haendler || ""));
    if (letzte && letzte.preis === b.preis && letzte.url === b.ad.url) continue;
    daten.verlauf.push({ datum: berlin, produkt: b.produkt, zustand: b.zustand, preis: b.preis, haendler: "Kleinanzeigen " + b.ad.ort, url: b.ad.url });
    geaendert = true;
  }
  for (const a of aussortiert) {
    if (daten.verlauf.some(v => v.url === a.url && v.preis === a.preis)) continue;
    daten.verlauf.push({ datum: berlin, produkt: a.p, zustand: "gebraucht", preis: a.preis, haendler: "(scam: " + a.grund + ")", url: a.url });
    geaendert = true;
  }
  const grenzeDatum = new Date(jetzt - 30 * 864e5).toISOString().slice(0, 10);
  const vorher = daten.verlauf.length;
  daten.verlauf = daten.verlauf.filter(v => (v.datum || "") >= grenzeDatum);
  daten.geprueft = daten.geprueft.filter(g => (g.datum || "") >= grenzeDatum);
  if (daten.verlauf.length !== vorher) geaendert = true;
  if (geaendert) fs.writeFileSync(DATEI, JSON.stringify(daten, null, 1) + "\n");

  // Kompakte Ausgabe fuer den Agenten
  console.log("STAND " + berlin + " | " + gesehen.size + " Anzeigen gelesen | preise.json " + (geaendert ? "geaendert" : "unveraendert"));
  if (fehler.length) console.log("FETCH-FEHLER: " + fehler.join(", "));
  // Statuszeile fuer den Workflow: BLOCKIERT, wenn keine einzige Suche durchkam
  const status = fehler.length === SUCHEN.length ? "BLOCKIERT" : fehler.length ? "TEILWEISE" : "OK";
  console.log("STATUS " + status);
  console.log("BESTPREISE: " + Object.values(best).sort((a, b) => a.produkt.localeCompare(b.produkt))
    .map(b => b.produkt + "/" + b.zustand + " " + b.preis + "€").join(" | "));
  if (aussortiert.length) console.log("AUSSORTIERT: " + aussortiert.map(a => a.p + " " + a.preis + "€ " + a.grund + " " + a.url).join(" ; "));
  if (!kandidaten.length) console.log("KEINE KANDIDATEN");
  else for (const k of kandidaten) console.log("KANDIDAT " + JSON.stringify(k));
})().catch(e => { console.log("SKRIPT-FEHLER: " + e.message); process.exit(1); });
