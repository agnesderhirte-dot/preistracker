// Taeglicher Lauf (GitHub Action): Preise holen, daten.json fortschreiben, bei Angeboten ntfy senden.
//   node pruefen.mjs          normaler Lauf (hoechstens einmal pro Tag)
//   node pruefen.mjs --jetzt  auch wenn heute schon geprueft wurde
//   node pruefen.mjs --test   zusaetzlich eine Test-Nachricht aufs Handy
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const RANG = { normal: 0, gut: 1, "sehr gut": 2 };
const euro = x => x.toFixed(2).replace(".", ",") + " €";

// Was ist neu? Gemeldet wird ein Angebot beim Start, bei besserer Stufe oder niedrigerem Preis,
// nicht jeden Tag erneut. Endet es, wird es vergessen und kann spaeter wieder gemeldet werden.
export function neueAngebote(sorten, gemeldet) {
  const neu = [];
  for (const s of sorten) {
    const alt = gemeldet[s.id];
    if (s.stufe === "normal") { delete gemeldet[s.id]; continue; }
    if (!alt || s.preis < alt.preis || RANG[s.stufe] > RANG[alt.stufe]) neu.push(s);
  }
  return neu.sort((a, b) => a.preis - b.preis);
}

export function nachricht(neu, rollen) {
  const top = neu.some(s => s.stufe === "sehr gut");
  const zeilen = neu.slice(0, 8).map(s =>
    `${s.stufe === "sehr gut" ? "🔥" : "🟢"} ${s.name} ${s.typ}: ${euro(s.preis)} je Rolle` +
    (s.normal > s.preis ? ` statt ${euro(s.normal)}` : "") + `, ${s.farben.length} Farben`);
  if (neu.length > 8) zeilen.push(`… und ${neu.length - 8} weitere`);
  return {
    title: top ? "Bambu Lab: SEHR GUTES Filament-Angebot" : "Bambu Lab: gutes Filament-Angebot",
    message: zeilen.join("\n") + `\nGilt schon bei ${rollen} Rollen in ${rollen} verschiedenen Farben.`,
    priority: top ? 5 : 3,
    tags: [top ? "fire" : "green_circle"],
    click: neu[0].url,
  };
}

// Versand laeuft ueber die Vercel-Funktion api/melden.js; der Job weist sich mit seinem GitHub-Token aus.
async function senden(n) {
  for (let v = 1; ; v++) {
    try {
      const t = await fetch(process.env.ACTIONS_ID_TOKEN_REQUEST_URL + "&audience=bambu-filament-preise", {
        headers: { Authorization: "Bearer " + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN }, signal: AbortSignal.timeout(20000),
      });
      const { value } = await t.json();
      const r = await fetch(process.env.BASIS_URL + "/api/melden", {
        method: "POST", headers: { Authorization: "Bearer " + value, "Content-Type": "application/json" },
        body: JSON.stringify(n), signal: AbortSignal.timeout(45000),
      });
      if (!r.ok) throw new Error("Versand HTTP " + r.status + " " + (await r.text()).slice(0, 200));
      console.log("ntfy gesendet: " + n.title);
      return;
    } catch (e) {
      if (v >= 3) throw e;
      await new Promise(r => setTimeout(r, 10000));
    }
  }
}

async function holen() {
  let letzter;
  for (let v = 1; v <= 3; v++) {
    try {
      const r = await fetch(process.env.BASIS_URL + "/api/preise", { signal: AbortSignal.timeout(90000) });
      const j = await r.json();
      if (r.ok && j.sorten?.length) return j;
      letzter = new Error((j.fehler || ["HTTP " + r.status]).join("; "));
    } catch (e) { letzter = e; }
    if (v < 3) await new Promise(r => setTimeout(r, 30000));
  }
  throw letzter;
}

async function lauf() {
  const datei = new URL("./daten.json", import.meta.url);
  const e = JSON.parse(fs.readFileSync(new URL("./einstellungen.json", import.meta.url), "utf8"));
  const d = fs.existsSync(datei) ? JSON.parse(fs.readFileSync(datei, "utf8")) : {};
  d.verlauf ||= []; d.gemeldet ||= {}; d.fehlschlaege ||= 0;
  const heute = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  const speichern = () => fs.writeFileSync(datei, JSON.stringify(d, null, 1) + "\n");

  if (process.argv.includes("--test")) {
    await senden({ title: "Bambu-Filament-Tracker ist aktiv", priority: 3, tags: ["white_check_mark"],
      message: "Test: So kommen die Angebote bei dir an. Geprueft wird einmal am Tag." });
  }
  if (d.geprueft === heute && !process.argv.includes("--jetzt")) { console.log("Heute schon geprueft"); return; }

  let j;
  try { j = await holen(); } catch (err) {
    d.fehlschlaege++;
    console.log("::warning::Abruf fehlgeschlagen: " + err.message);
    if (d.fehlschlaege === 4) { // zwei Laeufe am Tag: nach rund zwei Tagen einmal Bescheid geben
      await senden({ title: "Bambu-Filament-Tracker gestoert", priority: 4, tags: ["warning"],
        message: "Die Preise lassen sich seit zwei Tagen nicht lesen. Bitte in Claude reparieren lassen." });
    }
    speichern();
    return;
  }
  for (const f of j.fehler) console.log("::warning::" + f);

  const neu = neueAngebote(j.sorten, d.gemeldet);
  if (neu.length) {
    await senden(nachricht(neu, e.rollen)); // schlaegt das fehl, wird nichts gespeichert und spaeter neu versucht
    for (const s of neu) d.gemeldet[s.id] = { preis: s.preis, stufe: s.stufe, datum: heute };
  }
  d.geprueft = heute;
  d.zeit = j.zeit;
  d.fehlschlaege = 0;
  d.rollen = e.rollen; d.sehrGutBis = e.sehrGutBis; d.gutBis = e.gutBis;
  d.sorten = j.sorten;
  d.fehler = j.fehler;
  d.verlauf = d.verlauf.filter(v => v.datum !== heute);
  d.verlauf.push({ datum: heute, preise: Object.fromEntries(j.sorten.map(s => [s.id, s.preis])) });
  d.verlauf = d.verlauf.slice(-365);
  speichern();
  for (const s of j.sorten) console.log(`${s.stufe.padEnd(8)} ${euro(s.preis).padStart(8)}  ${s.name} ${s.typ} (${s.farben.length} Farben)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  lauf().catch(e => { console.log("::error::" + e.message); process.exit(1); });
}
