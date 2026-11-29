import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");

test("extended alerts preserve existing post and group deep links", () => {
  const box = read("src/components/CommunityNotifications.jsx");
  const app = read("src/App.jsx");
  assert.match(box, /onOpenPost\?\.\(item\.postId\)/);
  assert.match(box, /onOpenGroup\?\.\(item\.groupId\)/);
  assert.match(box, /onOpenActivity\?\.\(item\)/);
  assert.match(box, /item\.type === "hire" \? "\/api\/notifications\/hire\/" : "\/api\/notifications\/activity\/"/);
  assert.match(app, /onOpenActivity=\{\(item\) =>/);
  assert.match(app, /setSaleInboxRequested\(true\)/);
  assert.match(app, /item\.destination === "verification"/);
});
