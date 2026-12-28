// node --test bambu/test/test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { neueAngebote, nachricht } from "../pruefen.mjs";
const { auswerten } = createRequire(import.meta.url)("../lib/shop.js");
const E = { rollen: 3, sehrGutBis: 10.99, gutBis: 14.99 };

function seite(farben, staffel, { strich } = {}) {
  const ld = { name: "PLA Basic", hasVariant: farben.map((f, i) => ({
    sku: String(100 + i), name: `PLA Basic - ${f.n} (1010${i}) / Nachfüllung / 1 kg`,
    offers: { price: f.p, availability: "https://schema.org/" + (f.aus ? "OutOfStock" : "InStock"),
      ...(strich && { priceSpecification: { price: strich } }) } })) };
  const text = "Schöner Text\n5:mit Fallen";
  let strom = "1:T" + Buffer.byteLength(text).toString(16) + "," + text;
  staffel.forEach(([ab, p], i) => { strom += `a${i}:{"gradientDiscountPrice":${p},"thresholdValue":${ab}}\n`; });
  strom += `b:[${staffel.map((_, i) => `"$a${i}"`).join(",")}]\n2:I[1,["x"]]\n`;
  farben.forEach((f, i) => { strom += `c${i}:{"id":"${100 + i}","price":${strich || f.p},"discountPrice":${strich ? f.p : null},"gradientDiscountSkus":"$b"}\n`; });
  const mitte = Math.floor(strom.length / 2);
  const push = s => `<script>self.__next_f.push(${JSON.stringify([1, s])})</script>`;
  return `<script id="product-jsonld" type="application/ld+json">${JSON.stringify(ld)}</script>` + push(strom.slice(0, mitte)) + push(strom.slice(mitte));
}
const F = p => ["Blau", "Schwarz", "Grün", "Rot"].map(n => ({ n, p }));

test("Rabatt erst ab 4 Rollen zaehlt nicht", () => {
  const [g] = auswerten(seite(F(16.99), [[4, 12.7425], [6, 11.04]]), "x", E);
  assert.equal(g.preis, 16.99); assert.equal(g.stufe, "normal"); assert.equal(g.staffel[0].preis, 12.74);
});
test("Rabatt ab 2 Rollen zaehlt", () => {
  const [g] = auswerten(seite(F(16.99), [[2, 13.5]]), "x", E);
  assert.equal(g.preis, 13.5); assert.equal(g.stufe, "gut");
});
test("Sofortrabatt auf Einzelrolle", () => {
  const [g] = auswerten(seite(F(9.99), [], { strich: 16.99 }), "x", E);
  assert.equal(g.preis, 9.99); assert.equal(g.normal, 16.99); assert.equal(g.stufe, "sehr gut");
});
test("Eine einzelne billige Farbe ist kein Angebot", () => {
  const f = F(16.99); f[0].p = 9.99;
  assert.equal(auswerten(seite(f, []), "x", E)[0].preis, 16.99);
});
test("Ausverkaufte Farben zaehlen nicht", () => {
  const f = F(9.99); f[0].aus = f[1].aus = true;
  assert.throws(() => auswerten(seite(f, []), "x", E));
});
test("Meldung nur bei neu, billiger oder besser", () => {
  const s = (preis, stufe) => [{ id: "a", name: "PLA", typ: "Refill", preis, stufe, normal: 16.99, farben: ["a", "b", "c"], url: "u" }];
  const g = {};
  assert.equal(neueAngebote(s(13.5, "gut"), g).length, 1);
  g.a = { preis: 13.5, stufe: "gut" };
  assert.equal(neueAngebote(s(13.5, "gut"), g).length, 0);
  assert.equal(neueAngebote(s(10, "sehr gut"), g).length, 1);
  neueAngebote(s(16.99, "normal"), g); assert.deepEqual(g, {});
  assert.equal(nachricht(s(10, "sehr gut"), 3).priority, 5);
});
test("Senden darf nur der eigene Workflow", async () => {
  const crypto = await import("node:crypto");
  const { anspruchOk, signaturOk } = createRequire(import.meta.url)("../api/melden.js");
  const c = { iss: "https://token.actions.githubusercontent.com", aud: "bambu-filament-preise",
    repository: "agnesderhirte-dot/preistracker", ref: "refs/heads/main", exp: 2000, nbf: 900 };
  assert.ok(anspruchOk(c, 1000));
  for (const x of [{ repository: "fremd/repo" }, { ref: "refs/heads/x" }, { aud: "y" }, { iss: "z" }, { exp: 900 }])
    assert.ok(!anspruchOk({ ...c, ...x }, 1000));
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const keys = [{ ...publicKey.export({ format: "jwk" }), kid: "1" }];
  const b = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  const daten = b({ alg: "RS256", kid: "1" }) + "." + b(c);
  const sig = crypto.sign("RSA-SHA256", Buffer.from(daten), privateKey).toString("base64url");
  assert.ok(signaturOk(daten + "." + sig, keys));
  assert.ok(!signaturOk(b({ alg: "RS256", kid: "1" }) + "." + b({ ...c, ref: "x" }) + "." + sig, keys));
  assert.ok(!signaturOk(b({ alg: "none", kid: "1" }) + "." + b(c) + ".", keys));
});
