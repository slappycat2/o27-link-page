// Tests for the parsing and building logic inside index.html.
// Run with: node --test test/link.test.mjs
// Uses only Node's built-in modules; nothing is installed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import vm from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8")
  .replace(/\r\n?/g, "\n"); // the HTML parser normalises line ends the same way

function onlyBlock(tag) {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g");
  const found = [...html.matchAll(re)];
  assert.equal(found.length, 1, `exactly one <${tag}> block`);
  return found[0][1];
}

const scriptText = onlyBlock("script");
const styleText = onlyBlock("style");

const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(scriptText, sandbox);
const parseLink = sandbox.parseLink;

// Copies the result out of the sandbox realm so plain comparisons work.
function parse(hash) {
  return JSON.parse(JSON.stringify(parseLink(hash)));
}

const TARGET_SHAPE = /^obsidian:\/\/open\?vault=o27&file=(?:[A-Za-z0-9._-]|%[0-9A-F]{2})+$/;

// Every good result: the fixed shape, exactly two parameters, vault o27,
// and a file value that decodes to what Obsidian should open.
function expectOk(hash, { name, heading = null, block = null, file }) {
  const r = parse(hash);
  assert.equal(r.ok, true, `expected ${JSON.stringify(hash)} to be accepted: ${r.error}`);
  assert.equal(r.name, name);
  assert.equal(r.heading, heading);
  assert.equal(r.block, block);
  assert.match(r.target, TARGET_SHAPE);
  const url = new URL(r.target);
  assert.equal(url.protocol, "obsidian:");
  assert.equal(url.host, "open");
  assert.equal(url.pathname, "");
  assert.equal(url.hash, "");
  assert.deepEqual([...url.searchParams.keys()], ["vault", "file"]);
  assert.equal(url.searchParams.get("vault"), "o27");
  assert.equal(url.searchParams.get("file"), file);
  return r;
}

function expectRejected(hash) {
  const r = parse(hash);
  assert.equal(r.ok, false, `expected ${JSON.stringify(hash)} to be rejected`);
  assert.equal(typeof r.error, "string");
  assert.ok(r.error.length > 0);
  assert.equal(r.target, undefined);
  return r;
}

test("the documented form: emoji name with a block", () => {
  const r = expectOk("#%F0%9F%90%B5%20Example%20Note%23%5Eabc12", {
    name: "\u{1F435} Example Note",
    block: "abc12",
    file: "\u{1F435} Example Note#^abc12",
  });
  assert.equal(
    r.target,
    "obsidian://open?vault=o27&file=%F0%9F%90%B5%20Example%20Note%23%5Eabc12",
  );
});

test("a heading", () => {
  const r = expectOk("#Example%20Note%23Some%20Heading", {
    name: "Example Note",
    heading: "Some Heading",
    file: "Example Note#Some Heading",
  });
  assert.equal(r.target, "obsidian://open?vault=o27&file=Example%20Note%23Some%20Heading");
});

test("a block", () => {
  const r = expectOk("#Example%23%5Eab-12-CD", {
    name: "Example",
    block: "ab-12-CD",
    file: "Example#^ab-12-CD",
  });
  assert.equal(r.target, "obsidian://open?vault=o27&file=Example%23%5Eab-12-CD");
});

test("a plain name, with or without the leading #", () => {
  for (const hash of ["#Example", "Example"]) {
    const r = expectOk(hash, { name: "Example", file: "Example" });
    assert.equal(r.target, "obsidian://open?vault=o27&file=Example");
  }
});

test("emoji names, including joined emoji and variation selectors", () => {
  for (const name of ["\u{1F469}\u{200D}\u{1F4BB} Notes", "\u{2764}\u{FE0F} Ideas", "\u{1F435}"]) {
    expectOk("#" + encodeURIComponent(name), { name, file: name });
  }
});

test("characters encodeURIComponent leaves alone are encoded too", () => {
  const r = expectOk("#" + encodeURIComponent("Note (draft) ~ it's!"), {
    name: "Note (draft) ~ it's!",
    file: "Note (draft) ~ it's!",
  });
  assert.equal(
    r.target,
    "obsidian://open?vault=o27&file=Note%20%28draft%29%20%7E%20it%27s%21",
  );
});

test("malformed percent encoding is rejected", () => {
  for (const hash of ["#%", "#%E", "#%ZZ", "#Note%2", "#%C3%28", "#%E0%A4%A", "#%ED%A0%80"]) {
    expectRejected(hash);
  }
});

test("an empty hash is rejected", () => {
  for (const hash of ["", "#", undefined, null, 42]) {
    expectRejected(hash);
  }
});

test("a raw # left in the hash is rejected", () => {
  for (const hash of ["#Note#Heading", "##Note", "#Note%23H1#H2", "#Note#"]) {
    expectRejected(hash);
  }
});

test("control characters are rejected in the name and the heading", () => {
  for (const hash of [
    "#Note%00", "#Note%0A", "#%09Note", "#Note%1F", "#Note%7F", "#Note%C2%85",
    "#Note%E2%80%AE", "#Note%23Head%0Aing", "#Note%23Head%7F",
  ]) {
    expectRejected(hash);
  }
});

test("invisible characters are rejected in the name and the heading", () => {
  const invisible = {
    "U+200B": "\u{200B}", "U+2060": "\u{2060}", "U+FEFF": "\u{FEFF}",
    "U+00AD": "\u{AD}", "U+2028": "\u{2028}", "U+2029": "\u{2029}",
  };
  for (const [label, ch] of Object.entries(invisible)) {
    const encoded = encodeURIComponent(ch);
    for (const hash of [
      "#Note" + encoded,            // percent-encoded in the name
      "#" + encoded + "Note",       // at the start of the name
      "#No" + ch + "te",            // raw in the name
      "#Note%23Head" + encoded,     // in the heading
    ]) {
      const r = parse(hash);
      assert.equal(r.ok, false, `${label} in ${JSON.stringify(hash)} should be rejected`);
    }
  }
});

test("the zero-width joiner is still allowed", () => {
  const name = "a\u{200D}b";
  expectOk("#" + encodeURIComponent(name), { name, file: name });
  expectOk("#Note%23" + encodeURIComponent(name), { name: "Note", heading: name, file: "Note#" + name });
});

test("a lone surrogate is rejected, not thrown", () => {
  for (const hash of ["\u{D800}", "#Note\u{DFFF}", "#\u{DC00}x", "#Note%23\u{D800}", "#Note%23H\u{DBFF}"]) {
    let r;
    assert.doesNotThrow(() => { r = parse(hash); }, `parseLink(${JSON.stringify(hash)}) must not throw`);
    assert.equal(r.ok, false, `${JSON.stringify(hash)} should be rejected`);
    assert.equal(r.error, "The link is not encoded correctly.");
  }
});

test("characters a file name cannot have are rejected", () => {
  for (const ch of ["/", "?", ":", "*", "\"", "\\", "<", ">", "|", "^", "[", "]"]) {
    expectRejected("#a" + encodeURIComponent(ch) + "b");
  }
  for (const hash of ["#a/b", "#a?b", "#a:b", "#..%2Fsecret", "#C:%5CWindows"]) {
    expectRejected(hash);
  }
});

test("a leading dot is rejected", () => {
  for (const hash of ["#.hidden", "#%2Eobsidian", "#..", "#.%23Heading"]) {
    expectRejected(hash);
  }
});

test("an attempt to add &vault= stays inside the file value", () => {
  for (const hash of ["#Note%26vault%3Dother", "#Note&vault=other"]) {
    const r = expectOk(hash, { name: "Note&vault=other", file: "Note&vault=other" });
    assert.equal(r.target, "obsidian://open?vault=o27&file=Note%26vault%3Dother");
  }
  expectOk("#Note%23H%26vault%3Dother", {
    name: "Note",
    heading: "H&vault=other",
    file: "Note#H&vault=other",
  });
});

test("an attempt to add &path= stays inside the file value or is rejected", () => {
  expectOk("#Note&path=x", { name: "Note&path=x", file: "Note&path=x" });
  expectOk("#Note%26path%3Dx", { name: "Note&path=x", file: "Note&path=x" });
  expectRejected("#Note%26path%3D%2Fetc%2Fhosts");
  expectRejected("#Note%26path%3DC%3A%5Cx");
});

test("%23%23 and other second # signs are rejected", () => {
  for (const hash of ["#Note%23%23", "#Note%23%23H", "#Note%23H%23I", "#Note%23%5Eab%23c", "#%23Note"]) {
    expectRejected(hash);
  }
});

test("an empty heading or block is rejected", () => {
  expectRejected("#Note%23");
  expectRejected("#Note%23%5E");
});

test("the length cap is 300 characters", () => {
  expectOk("#" + "a".repeat(300), { name: "a".repeat(300), file: "a".repeat(300) });
  expectRejected("#" + "a".repeat(301));
  const emoji300 = "\u{1F435}".repeat(300);
  expectOk("#" + encodeURIComponent(emoji300), { name: emoji300, file: emoji300 });
  expectRejected("#" + encodeURIComponent("\u{1F435}".repeat(301)));
  expectRejected("#Note%23" + "h".repeat(301));
  expectRejected("#Note%23%5E" + "b".repeat(301));
});

test("javascript:-looking names are rejected, and no target leaves obsidian://", () => {
  for (const hash of [
    "#javascript:alert(1)", "#javascript%3Aalert(1)", "#JaVaScRiPt%3Aalert%281%29",
    "#data:text/html,x", "#obsidian://open?vault=other",
  ]) {
    expectRejected(hash);
  }
  const r = expectOk("#javascript", { name: "javascript", file: "javascript" });
  assert.ok(r.target.startsWith("obsidian://open?vault=o27&file="));
});

test("block ids with bad characters are rejected", () => {
  for (const block of ["ab_c", "ab c", "ab.c", "\u{E9}t\u{E9}", "ab%c", "^ab", "ab&vault=x", "ab/c"]) {
    expectRejected("#Note%23%5E" + encodeURIComponent(block));
  }
});

test("headings may hold what file names cannot, except [ ] | #", () => {
  expectOk("#Note%23" + encodeURIComponent("Q&A: why? 2/3 ^x"), {
    name: "Note",
    heading: "Q&A: why? 2/3 ^x",
    file: "Note#Q&A: why? 2/3 ^x",
  });
  for (const ch of ["[", "]", "|"]) {
    expectRejected("#Note%23a" + encodeURIComponent(ch) + "b");
  }
});

test("the CSP hashes match the inline script and style", () => {
  const sha = (text) => createHash("sha256").update(text, "utf8").digest("base64");
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/);
  assert.ok(csp, "a CSP meta tag");
  const policy = csp[1];
  assert.match(policy, /(^|; )default-src 'none'(;|$)/);
  assert.match(policy, /(^|; )base-uri 'none'(;|$)/);
  assert.match(policy, /(^|; )form-action 'none'(;|$)/);
  assert.ok(policy.includes(`script-src 'sha256-${sha(scriptText)}'`), "script hash matches");
  assert.ok(policy.includes(`style-src 'sha256-${sha(styleText)}'`), "style hash matches");
});

test("the page loads nothing from elsewhere and keeps nothing", () => {
  assert.ok(html.includes('<meta name="referrer" content="no-referrer">'));
  assert.ok(html.includes('<meta name="viewport"'));
  for (const banned of ["http://", "https://", "//cdn", "<link", " src=", "@import", "url("]) {
    assert.ok(!html.includes(banned), `no ${banned}`);
  }
  for (const banned of [
    "innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "Function(",
    "fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket", "localStorage",
    "sessionStorage", "indexedDB", "cookie", "location.href =", "location.assign",
    "location.replace", "window.open",
  ]) {
    assert.ok(!scriptText.includes(banned), `script has no ${banned}`);
  }
});

test("the page source is plain ASCII, so no invisible character hides in it", () => {
  const bytes = readFileSync(new URL("../index.html", import.meta.url));
  const offending = [...bytes].filter((b) => b > 0x7e || (b < 0x20 && b !== 0x0a));
  assert.deepEqual(offending, []);
});

test("the fixed help texts are in the page", () => {
  assert.ok(html.includes("If nothing happens, open this page in Safari."));
  assert.ok(scriptText.includes('"Go back to the app and ask for a new link."'));
  assert.ok(scriptText.includes("document.title = result.name + "));
});

test("GitHub Pages serves the files as they are", () => {
  assert.ok(existsSync(new URL("../.nojekyll", import.meta.url)), ".nojekyll is present");
});
