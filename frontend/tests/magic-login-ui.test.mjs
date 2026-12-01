import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("React authentication screen supports sending and confirming magic links", () => {
  const auth = read("src/components/AuthGate.jsx");
  assert.match(auth, /"magic-confirm"/);
  assert.match(auth, /\/api\/auth\/magic\/request/);
  assert.match(auth, /\/api\/auth\/magic\/consume/);
  assert.match(auth, /Confirm sign-in/);
  assert.match(auth, /Email sign-in link/);
  assert.match(auth, /Sign in with an email link instead/);
  assert.match(auth, /history\.replaceState\(null, "", window\.location\.pathname \+ window\.location\.search\)/);
  assert.match(auth, /onAuthenticated\(result\)/);
});

test("email link does not replace Google or password login", () => {
  const auth = read("src/components/AuthGate.jsx");
  assert.match(auth, /\/api\/auth\/login/);
  assert.match(auth, /\/api\/auth\/register/);
  assert.match(auth, /<GoogleSignIn/);
  assert.match(auth, /Forgot password\?/);
});

test("existing session can open an email sign-in link", () => {
  const app = read("src/App.jsx");
  assert.match(app, /window\.location\.hash\.startsWith\("#magic_token="\)/);
  assert.match(app, /if \(!token \|\| resetMode \|\| magicMode\)/);
  assert.match(app, /setMagicMode\(false\)/);
});

test("login response never sends email-link token through query parameters", () => {
  const source = read("../src/controllers/magicLoginController.js");
  assert.match(source, /link\.hash = new URLSearchParams/);
  assert.doesNotMatch(source, /link\.searchParams\.set\("magic_token"/);
  const vercel = JSON.parse(read("vercel.json"));
  const login = vercel.headers.find((route) => route.source === "/login");
  assert.ok(login.headers.some((header) => header.key === "Referrer-Policy" && header.value === "no-referrer"));
});
