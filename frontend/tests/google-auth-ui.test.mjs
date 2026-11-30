import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Google code client renders only when public ID is configured", () => {
  const ui = read("src/components/GoogleSignIn.jsx");
  assert.match(ui, /VITE_GOOGLE_CLIENT_ID/);
  assert.match(ui, /if \(!clientId\) return null/);
  assert.match(ui, /google\.accounts\.oauth2\.initCodeClient/);
  assert.match(ui, /scope: "openid email profile"/);
  assert.match(ui, /ux_mode: "popup"/);
  assert.match(ui, /X-Requested-With/);
  assert.doesNotMatch(ui, /GOOGLE_CLIENT_SECRET/);
});

test("standard email and password flow stays available beside Google login", () => {
  const auth = read("src/components/AuthGate.jsx");
  assert.match(auth, /api\("\/api\/auth\/login"/);
  assert.match(auth, /api\("\/api\/auth\/register"/);
  assert.match(auth, /api\("\/api\/auth\/google\/complete"/);
  assert.match(auth, /finishGoogleSignup/);
  assert.match(auth, /<GoogleSignIn disabled=\{busy\}/);
  assert.match(auth, /googlePending &&/);
  assert.match(auth, /termsAccepted: true/);
});

test("existing users can link Google only from account settings", () => {
  const app = read("src/App.jsx");
  const settings = read("src/components/GoogleAccountSettings.jsx");
  assert.match(app, /<GoogleAccountSettings \/>/);
  assert.match(settings, /api\("\/api\/auth\/google\/status"/);
  assert.match(settings, /<GoogleSignIn mode="link"/);
});

test("classic signup offers a Google alternative", () => {
  const signup = read("public/classic/signup-customer.html");
  assert.match(signup, /Continue with Google/);
  assert.match(signup, /href="\/login\?signupWithGoogle=1"/);
});
