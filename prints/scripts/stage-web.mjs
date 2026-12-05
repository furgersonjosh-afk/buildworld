// Copy the static Baller Prints site into www/ for Capacitor.
// webDir cannot be the project root: that would copy android/ and node_modules
// into the APK. GitHub Pages keeps serving the files in this folder directly.
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const www = path.join(root, "www");

const files = [
  "index.html",
  "app.js",
  "printer.js",
  "styles.css",
  "catalog.json",
  "manifest.json",
  "sw.js",
  "icon-192.png",
  "icon-512.png"
];

await rm(www, { recursive: true, force: true });
await mkdir(www, { recursive: true });
for (const name of files) {
  await cp(path.join(root, name), path.join(www, name));
}
await cp(path.join(root, "previews"), path.join(www, "previews"), { recursive: true });
await cp(path.join(root, "gcode"), path.join(www, "gcode"), { recursive: true });
console.log("Staged Baller Prints into www/");
