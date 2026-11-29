const request = require("supertest");
const bcrypt = require("bcryptjs");
const app = require("../src/index");
const User = require("../src/models/user");
const CommunityPost = require("../src/models/CommunityPost");
const Group = require("../src/models/NeighbourhoodGroup");
const GroupPost = require("../src/models/GroupPost");
const ActivityNotification = require("../src/models/ActivityNotification");

describe("Private community and group activity notifications", () => {
  const nonce = Date.now() + "-" + Math.floor(Math.random() * 100000);
  const ids = [];
  const postIds = [];
  const groupIds = [];
  let owner, actor, outsider, ownerToken, actorToken, outsiderToken;
  const auth = (token) => ({ Authorization: "Bearer " + token });

  async function makeUser(name, i) {
    const password = await bcrypt.hash("TestPass123!", 10);
    const user = await User.create({
      fullName: name, role: "customer", email: "activity-" + i + "-" + nonce + "@example.com",
      phone: "091" + String(Date.now() + i).slice(-8), password, city: "Ikeja", state: "Lagos"
    });
    ids.push(user._id);
    const login = await request(app).post("/api/auth/login")
      .send({ identifier: user.email, password: "TestPass123!" });
    expect(login.status).toBe(200);
    return [user, login.body.token];
  }

  beforeAll(async () => {
    [owner, ownerToken] = await makeUser("Original Post Owner", 1);
    [actor, actorToken] = await makeUser("Post Responder", 2);
    [outsider, outsiderToken] = await makeUser("Unrelated Member", 3);
  });

  afterAll(async () => {
    await ActivityNotification.deleteMany({ recipient: { $in: ids } });
    await GroupPost.deleteMany({ group: { $in: groupIds } });
    await Group.deleteMany({ _id: { $in: groupIds } });
    await CommunityPost.deleteMany({ _id: { $in: postIds } });
    await User.deleteMany({ _id: { $in: ids } });
  });

  test("post reactions and comments alert only the owner, not strangers or the actor", async () => {
    const published = await request(app).post("/api/community/posts")
      .set(auth(ownerToken)).send({ text: "Testing community notifications", audience: "national" });
    expect(published.status).toBe(201);
    const postId = published.body.post._id;
    postIds.push(postId);

    const react = await request(app).post("/api/community/posts/" + postId + "/reactions")
      .set(auth(actorToken)).send({});
    expect(react.status).toBe(200);
    const commented = await request(app).post("/api/community/posts/" + postId + "/comments")
      .set(auth(actorToken)).send({ text: "Useful information!" });
    expect(commented.status).toBe(201);

    const ownInbox = await request(app).get("/api/notifications").set(auth(ownerToken));
    expect(ownInbox.status).toBe(200);
    expect(ownInbox.body.unreadCount).toBe(2);
    expect(ownInbox.body.notifications.map((x) => x.activityType).sort())
      .toEqual(["post_comment", "post_reaction"]);
    expect(ownInbox.body.notifications.every((n) => n.postId === postId && !n.read)).toBe(true);
    expect(ownInbox.body.notifications.some((n) => n.title.includes("Post Responder"))).toBe(true);
    const combined = JSON.stringify(ownInbox.body);
    expect(combined).not.toContain(actor.email);
    expect(combined).not.toContain(actor.phone);
    expect((await request(app).get("/api/notifications").set(auth(actorToken))).body.notifications).toHaveLength(0);
    expect((await request(app).get("/api/notifications").set(auth(outsiderToken))).body.notifications).toHaveLength(0);
    expect((await request(app).get("/api/notifications/unread-count").set(auth(ownerToken))).body.unreadCount).toBe(2);

    const reaction = ownInbox.body.notifications.find((n) => n.activityType === "post_reaction");
    expect((await request(app).patch("/api/notifications/activity/" + reaction.id + "/read")
      .set(auth(outsiderToken))).status).toBe(404);
    expect((await request(app).patch("/api/notifications/activity/not-an-id/read")
      .set(auth(ownerToken))).status).toBe(404);
    const marked = await request(app).patch("/api/notifications/activity/" + reaction.id + "/read")
      .set(auth(ownerToken));
    expect(marked.status).toBe(200);
    expect((await request(app).get("/api/notifications/unread-count").set(auth(ownerToken))).body.unreadCount).toBe(1);

    const post = await request(app).get("/api/community/posts/" + postId).set(auth(ownerToken));
    expect(post.status).toBe(200);
    expect(post.body.post.text).toBe("Testing community notifications");
    expect(post.body.post.reactions).toBeUndefined();
    expect(post.body.post.reports).toBeUndefined();
    expect((await request(app).get("/api/community/posts/not-an-id").set(auth(ownerToken))).status).toBe(404);
    expect((await request(app).get("/api/notifications")).status).toBe(401);
  });

  test("reaction toggling removes its alert; self-engagement does not notify the author", async () => {
    const postId = postIds[0];
    const toggleOff = await request(app).post("/api/community/posts/" + postId + "/reactions")
      .set(auth(actorToken)).send({});
    expect(toggleOff.status).toBe(200);
    expect(toggleOff.body.reacted).toBe(false);
    const remaining = await request(app).get("/api/notifications").set(auth(ownerToken));
    expect(remaining.body.notifications).toHaveLength(1);
    expect(remaining.body.notifications[0].activityType).toBe("post_comment");
    await request(app).post("/api/community/posts/" + postId + "/reactions").set(auth(ownerToken)).send({});
    await request(app).post("/api/community/posts/" + postId + "/comments")
      .set(auth(ownerToken)).send({ text: "Replying to my own post" });
    const same = await request(app).get("/api/notifications").set(auth(ownerToken));
    expect(same.body.notifications).toHaveLength(1);
    const all = await request(app).patch("/api/notifications/read-all").set(auth(ownerToken));
    expect(all.status).toBe(200);
    expect((await request(app).get("/api/notifications/unread-count").set(auth(ownerToken))).body.unreadCount).toBe(0);
  });

  test("group post alerts remain private to current group members", async () => {
    await User.updateOne({ _id: owner._id }, { $set: { isVerified: true } });
    const created = await request(app).post("/api/groups").set(auth(ownerToken))
      .send({ name: "Activity Test Group", description: "Alerts only for members", requiresVerifiedMembers: false });
    expect(created.status).toBe(201);
    const groupId = created.body.group._id;
    groupIds.push(groupId);

    const joined = await request(app).post("/api/groups/" + groupId + "/join")
      .set(auth(actorToken)).send({});
    expect(joined.status).toBe(200);
    const published = await request(app).post("/api/groups/" + groupId + "/posts")
      .set(auth(ownerToken)).send({ text: "A note for the group" });
    expect(published.status).toBe(201);
    const postId = published.body.post._id;
    const react = await request(app).post("/api/groups/" + groupId + "/posts/" + postId + "/reactions")
      .set(auth(actorToken)).send({});
    expect(react.status).toBe(200);
    const comment = await request(app).post("/api/groups/" + groupId + "/posts/" + postId + "/comments")
      .set(auth(actorToken)).send({ text: "I have a question!" });
    expect(comment.status).toBe(201);
    const notifications = await request(app).get("/api/notifications").set(auth(ownerToken));
    const groupAlerts = notifications.body.notifications.filter((n) => n.groupId === groupId && n.type === "activity");
    expect(groupAlerts).toHaveLength(2);
    expect(groupAlerts.every((n) => n.type === "activity" && n.postId === postId)).toBe(true);
    expect((await request(app).get("/api/notifications").set(auth(outsiderToken))).body.notifications).toHaveLength(0);

    // Once the owner leaves the group membership list, old alerts are no longer exposed.
    await Group.updateOne({ _id: groupId }, { $pull: { members: owner._id } });
    const afterLeave = await request(app).get("/api/notifications").set(auth(ownerToken));
    expect(afterLeave.body.notifications.some((n) => n.groupId === groupId)).toBe(false);
    const forbidden = await request(app).patch("/api/notifications/activity/" + groupAlerts[0].id + "/read")
      .set(auth(ownerToken));
    expect(forbidden.status).toBe(404);
  });
});
