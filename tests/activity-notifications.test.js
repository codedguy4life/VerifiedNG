const request = require("supertest");
const bcrypt = require("bcryptjs");
const app = require("../src/index");
const User = require("../src/models/user");
const CommunityPost = require("../src/models/CommunityPost");
const ActivityNotification = require("../src/models/ActivityNotification");
const Group = require("../src/models/NeighbourhoodGroup");
const GroupPost = require("../src/models/GroupPost");
const SaleItem = require("../src/models/SaleItem");
const SaleInquiry = require("../src/models/SaleInquiry");

describe("Private personal activity notifications", () => {
  const auth = (token) => ({ Authorization: "Bearer " + token });
  const unique = String(Date.now());
  let owner, actor, stranger, ownerToken, actorToken, strangerToken;

  beforeAll(async () => {
    const password = await bcrypt.hash("TestPass123!", 10);
    [owner, actor, stranger] = await Promise.all(["Owner", "Actor", "Stranger"].map((name, i) =>
      User.create({ fullName: "Activity " + name, email: "activity-" + i + "-" + unique + "@example.com",
        phone: "089" + String(i) + unique.slice(-7), password, city: "Ikeja", state: "Lagos",
        isVerified: true })));
    const tokens = await Promise.all([owner, actor, stranger].map((person) =>
      request(app).post("/api/auth/login").send({ identifier: person.email, password: "TestPass123!" })));
    [ownerToken, actorToken, strangerToken] = tokens.map((r) => r.body.token);
    expect(tokens.every((r) => r.status === 200 && r.body.token)).toBe(true);
  });

  afterAll(async () => {
    await ActivityNotification.deleteMany({ recipient: { $in: [owner._id, actor._id, stranger._id] } });
    await SaleInquiry.deleteMany({ $or: [{ seller: owner._id }, { buyer: actor._id }] });
    await SaleItem.deleteMany({ seller: owner._id });
    await GroupPost.deleteMany({ author: owner._id });
    await Group.deleteMany({ creator: owner._id });
    await CommunityPost.deleteMany({ author: owner._id });
    await User.deleteMany({ _id: { $in: [owner._id, actor._id, stranger._id] } });
  });

  test("likes/comments notify only post owner, are private, and can be marked read", async () => {
    const created = await request(app).post("/api/community/posts").set(auth(ownerToken))
      .send({ text: "This is a public test post about our neighbourhood.", audience: "national" });
    expect(created.status).toBe(201);
    const postId = created.body.post._id;
    const like = await request(app).post("/api/community/posts/" + postId + "/reactions").set(auth(actorToken)).send({});
    const comment = await request(app).post("/api/community/posts/" + postId + "/comments")
      .set(auth(actorToken)).send({ text: "Please keep this example comment private." });
    expect(like.status).toBe(200);
    expect(comment.status).toBe(201);

    const inbox = await request(app).get("/api/notifications").set(auth(ownerToken));
    expect(inbox.status).toBe(200);
    expect(inbox.body.unreadCount).toBe(2);
    const kinds = inbox.body.notifications.map((n) => n.type);
    expect(kinds).toContain("post_like");
    expect(kinds).toContain("post_comment");
    expect(JSON.stringify(inbox.body)).not.toContain("Please keep this example comment private");
    expect((await request(app).get("/api/notifications").set(auth(actorToken))).body.notifications).toHaveLength(0);
    expect((await request(app).get("/api/notifications").set(auth(strangerToken))).body.notifications).toHaveLength(0);
    expect((await request(app).get("/api/notifications")).status).toBe(401);

    const notificationId = inbox.body.notifications.find((n) => n.type === "post_comment").id;
    expect((await request(app).patch("/api/notifications/activity/" + notificationId + "/read").set(auth(strangerToken))).status).toBe(404);
    expect((await request(app).patch("/api/notifications/activity/" + notificationId + "/read").set(auth(ownerToken))).status).toBe(200);
    expect((await request(app).get("/api/notifications/unread-count").set(auth(ownerToken))).body.unreadCount).toBe(1);
    expect((await request(app).patch("/api/notifications/read-all").set(auth(ownerToken))).status).toBe(200);
    expect((await request(app).get("/api/notifications/unread-count").set(auth(ownerToken))).body.unreadCount).toBe(0);

    const unlike = await request(app).post("/api/community/posts/" + postId + "/reactions").set(auth(actorToken)).send({});
    expect(unlike.body.reacted).toBe(false);
    const remaining = (await request(app).get("/api/notifications").set(auth(ownerToken))).body.notifications;
    expect(remaining.filter((n) => n.type === "post_like")).toHaveLength(0);
    expect((await request(app).patch("/api/notifications/activity/invalid/read").set(auth(ownerToken))).status).toBe(404);
  });

  test("group joining and interacting with posts notify the creator, without duplicates", async () => {
    const group = await Group.create({ name: "Activity Test Group", category: "General",
      city: "Ikeja", state: "Lagos", creator: owner._id, members: [owner._id] });
    const url = "/api/groups/" + group._id;
    expect((await request(app).post(url + "/join").set(auth(actorToken)).send({})).status).toBe(200);
    expect((await request(app).post(url + "/join").set(auth(actorToken)).send({})).status).toBe(200);
    const post = await GroupPost.create({ group: group._id, author: owner._id, text: "Group activity!" });
    expect((await request(app).post(url + "/posts/" + post._id + "/reactions").set(auth(actorToken)).send({})).status).toBe(200);
    expect((await request(app).post(url + "/posts/" + post._id + "/comments").set(auth(actorToken)).send({ text: "Hello group" })).status).toBe(201);
    const inbox = (await request(app).get("/api/notifications").set(auth(ownerToken))).body.notifications;
    expect(inbox.filter((n) => n.type === "group_join")).toHaveLength(1);
    expect(inbox.filter((n) => n.type === "group_like")).toHaveLength(1);
    expect(inbox.filter((n) => n.type === "group_comment")).toHaveLength(1);
    expect(inbox.find((n) => n.type === "group_comment").targetId).toBe(String(group._id));
  });

  test("marketplace first messages and replies notify the opposite participant", async () => {
    const listing = await SaleItem.create({ seller: owner._id, title: "Laptop test listing",
      category: "Electronics", subcategory: "Computers", price: 70000,
      city: "Ikeja", state: "Lagos" });
    const sent = await request(app).post("/api/sales/" + listing._id + "/inquiries")
      .set(auth(actorToken)).send({ message: "Hello, is this laptop still available?" });
    expect(sent.status).toBe(201);
    const thread = await SaleInquiry.findById(sent.body.threadId);
    expect(thread.messages).toHaveLength(1);
    const sellerNotifications = (await request(app).get("/api/notifications").set(auth(ownerToken))).body.notifications;
    expect(sellerNotifications.find((n) => n.type === "marketplace_message").targetId).toBe(String(thread._id));
    expect(JSON.stringify(sellerNotifications)).not.toContain("is this laptop still available");

    const reply = await request(app).post("/api/sales/inquiries/" + thread._id + "/messages")
      .set(auth(ownerToken)).send({ message: "Yes, it is available." });
    expect(reply.status).toBe(201);
    const buyerNotifications = (await request(app).get("/api/notifications").set(auth(actorToken))).body.notifications;
    expect(buyerNotifications.filter((n) => n.type === "marketplace_message")).toHaveLength(1);
    expect(buyerNotifications[0].destination).toBe("sale");
  });
});
