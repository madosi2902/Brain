// Lokaler Testserver ohne Netlify-Konto: statische Dateien + API + lokaler Blob-Speicher.
// Start: FAMILY_CODE=test node scripts/dev-server.mjs  →  http://localhost:8888
import http from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { BlobsServer } from "@netlify/blobs/server";

const PORT = Number(process.env.PORT || 8888);
const dir = process.env.BLOBS_DIR || ".netlify/local-blobs";
await mkdir(dir, { recursive: true });
const blobs = new BlobsServer({ directory: dir, port: 8971, token: "dev" });
await blobs.start();
process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({
  edgeURL: "http://localhost:8971", uncachedEdgeURL: "http://localhost:8971", siteID: "local", token: "dev",
})).toString("base64");
process.env.FAMILY_CODE ??= "test";

const { default: api } = await import("../netlify/functions/api.mjs");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith("/api/")) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const request = new Request(url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    const out = await api(request);
    res.writeHead(out.status, Object.fromEntries(out.headers));
    return res.end(Buffer.from(await out.arrayBuffer()));
  }
  const path = normalize(url.pathname === "/" ? "/index.html" : url.pathname).replace(/^(\.\.[/\\])+/, "");
  try {
    const body = await readFile(join("public", path));
    res.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end("Not found");
  }
}).listen(PORT, () => console.log(`Brain läuft auf http://localhost:${PORT} (Code: ${process.env.FAMILY_CODE})`));
