import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

function read(file, encoding = "utf8") {
  return readFileSync(new URL(`../${file}`, import.meta.url), encoding);
}

const page = read("restricted.html");
assert.match(page, /<meta name="robots" content="noindex, nofollow"/);
assert.match(page, /<meta name="referrer" content="no-referrer"/);
assert.doesNotMatch(page, /<script\b|\son\w+=|<base\b|<form\b|http-equiv="refresh"|<!--#include/i);
assert.doesNotMatch(read("sitemap.xml"), /restricted\.html/i);

// Only the user-initiated links may navigate. The empty link resolves against
// the requested URL, including when Apache serves this file for a nested path.
const links = [...page.matchAll(/<a\s[^>]*href="([^"]*)"[^>]*>\s*([^<]+)/g)];
assert.deepEqual(links.map(([, href, label]) => [href, label.trim()]), [
  ["", "Try Again"],
  ["https://adovasio.com", "Return to Homepage"]
]);

for (const [type, file] of [
  ["image/png", "assets/images/favicon-32.png"],
  ["image/png", "assets/images/adovasio-circle.png"],
  ["image/png", "assets/images/apple-touch-icon-180.png"],
  ["font/woff2", "shared/footer/manrope-latin-400-800.woff2"]
]) {
  assert.ok(page.includes(`data:${type};base64,${read(file, "base64")}`), `Check embedded ${file}`);
}
const resources = page.matchAll(/(?:\bsrc=|<link\s[^>]*\bhref=|url\()\s*["']?([^"'\s)>]+)/gi);
for (const [, url] of resources) {
  assert.match(url, /^(data:|#)/, "Resources must be embedded in the error document");
}

const styles = [...page.matchAll(/<style>([\s\S]*?)<\/style>/g)];
assert.equal(styles.length, 1);
const hash = createHash("sha256").update(styles[0][1].replace(/\r\n?/g, "\n")).digest("base64");
console.log(`Verified restricted.html. CSP style source 'sha256-${hash}'`);
