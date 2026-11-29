import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("all active signup forms welcome international members", () => {
  const reactSignup = read("src/components/AuthGate.jsx");
  const classicCustomer = read("public/classic/signup-customer.html");
  const classicProvider = read("public/classic/signup-provider.html");
  const providerScript = read("public/classic/js/signup-provider.js");
  assert.match(reactSignup, /country:value\("country"\)/);
  assert.match(classicCustomer, /id="countryInput"/);
  assert.match(classicProvider, /id="countryInput"/);
  assert.match(providerScript, /country:v\("countryInput"\)/);
  assert.doesNotMatch(providerScript, /valid Nigerian number/);
  assert.doesNotMatch(providerScript, /\^0\[7-9\]/);
  assert.doesNotThrow(() => new vm.Script(providerScript));
  assert.doesNotMatch(classicCustomer, /<select id="stateInput"/);
  assert.doesNotMatch(classicProvider, /<select id="stateInput"/);
});

test("member profiles use country plus free text region instead of Nigerian-only state dropdown", () => {
  const editor = read("src/components/ProfileEditor.jsx");
  assert.match(editor, /country: country\.trim\(\)/);
  assert.match(editor, /State \/ region \/ province/);
  assert.doesNotMatch(editor, /Choose your Nigerian state/);
  assert.doesNotMatch(editor, /<select value=\{state\}/);
});

test("marketplace shows each listing's currency and permits sellers to choose it", () => {
  const sale = read("src/components/ForSalePage.jsx");
  assert.match(sale, /moneyLabel\(item\.price, item\.currency\)/);
  assert.match(sale, /moneyLabel\(selected\.price, selected\.currency\)/);
  assert.match(sale, /currency, category, subcategory, imageUrl/);
  assert.match(sale, /const \[currency, setCurrency\]/);
});

test("public metadata describes worldwide access without promising country-specific news", () => {
  const routes = read("seo/routes.mjs");
  const home = read("public/classic/index.html");
  assert.match(routes, /"name": "Worldwide"/);
  assert.match(routes, /Communities, Local Services/);
  assert.doesNotMatch(home, /place for Nigerians/);
  assert.match(home, /communities wherever you are/i);
});
