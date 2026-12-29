// A tiny npm registry that serves the archives okala-X.Y.Z.tgz of a folder.
//   registry.mjs <folder> <port>
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import process from "node:process";

const [folder, port] = process.argv.slice(2);
const url = `http://127.0.0.1:${port}`;
const versions = () => Object.fromEntries(readdirSync(folder).flatMap((file) => {
  const version = /^okala-(.+)\.tgz$/.exec(file)?.[1];
  if (version === undefined) return [];
  const integrity = `sha512-${createHash("sha512").update(readFileSync(join(folder, file))).digest("base64")}`;
  return [[version, { name: "okala", version, dist: { tarball: `${url}/okala/-/${file}`, integrity } }]];
}));

createServer((request, response) => {
  const archive = /^\/okala\/-\/(okala-[\w.]+\.tgz)$/.exec(request.url ?? "")?.[1];
  if (archive !== undefined) return void response.end(readFileSync(join(folder, archive)));
  if (request.url !== "/okala") return void response.writeHead(404).end("{}");
  const all = versions();
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify({ name: "okala", "dist-tags": { latest: Object.keys(all).sort().at(-1) }, versions: all }));
}).listen(Number(port), "127.0.0.1", () => { process.stdout.write("ready\n"); });
