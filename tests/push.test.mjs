// Ende-zu-Ende: echtes Web-Push-Verschlüsseln + Senden an einen lokalen Fake-Push-Dienst.
import test from "node:test";
import assert from "node:assert/strict";
import https from "node:https";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createECDH, randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BlobsServer } from "@netlify/blobs/server";
import { generateVAPIDKeys } from "web-push";

test("Morgen-Erinnerung wird an registrierte Geräte geschickt", async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), "brain-cert-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=localhost", "-days", "1",
    "-keyout", join(tmp, "k.pem"), "-out", join(tmp, "c.pem")], { stdio: "ignore" });
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // nur für den lokalen Fake-Push-Dienst
  const blobs = new BlobsServer({ directory: await mkdtemp(join(tmpdir(), "brain-")), port: 8972, token: "t" });
  await blobs.start();
  process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({ edgeURL: "http://localhost:8972", uncachedEdgeURL: "http://localhost:8972", siteID: "s", token: "t" })).toString("base64");
  const vapid = generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
  process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
  process.env.FAMILY_CODE = "geheim";

  const received = [];
  const push = https.createServer({ key: readFileSync(join(tmp, "k.pem")), cert: readFileSync(join(tmp, "c.pem")) }, (req, res) => {
    received.push({ url: req.url, auth: req.headers.authorization, enc: req.headers["content-encoding"] });
    res.writeHead(req.url === "/gone" ? 410 : 201).end();
  });
  await new Promise((r) => push.listen(8973, r));
  t.after(async () => { push.close(); await blobs.stop(); });

  const { default: api } = await import("../netlify/functions/api.mjs");
  const call = (path, body) => api(new Request(`http://x/api/${path}`, {
    method: "POST", headers: { "x-family-code": "geheim", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
  const keys = { p256dh: ecdh.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") };

  assert.equal((await call("push/subscribe", { subscription: { endpoint: "https://localhost:8973/ok", keys }, memberId: "p1" })).status, 200);
  assert.equal((await call("push/subscribe", { subscription: { endpoint: "https://localhost:8973/gone", keys }, memberId: "p2" })).status, 200);

  const { sendBriefings } = await import("../netlify/lib/store.mjs");
  const result = await sendBriefings({ today: "2026-12-01" });
  assert.deepEqual(result, { sent: 1, removed: 1, failed: 0 });
  assert.equal(received.length, 2);
  assert.match(received[0].auth, /^vapid /);
  assert.equal(received[0].enc, "aes128gcm");
  // abgelaufenes Abo wurde entfernt
  const again = await sendBriefings({ today: "2026-12-01" });
  assert.equal(again.sent + again.removed, 1);

});
