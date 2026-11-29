const request = require("supertest");
const bcrypt = require("bcryptjs");
const app = require("../src/index");
const User = require("../src/models/user");
const Group = require("../src/models/NeighbourhoodGroup");
const SaleItem = require("../src/models/SaleItem");
const SaleInquiry = require("../src/models/SaleInquiry");
const ActivityNotification = require("../src/models/ActivityNotification");
const { notifyActivity } = require("../src/services/activityNotifications");

describe("Extended activity events retain PR17 privacy and navigation", () => {
  const nonce = Date.now() + "-" + Math.floor(Math.random() * 99999);
  const auth = (token) => ({ Authorization: "Bearer " + token });
  let owner, member, stranger, ownerToken, memberToken, strangerToken;
  const groups = [], listings = [];
  beforeAll(async () => {
    const password = await bcrypt.hash("TestPass123!", 10);
    const accounts = [];
    for (let i = 0; i < 3; i++) {
      accounts.push(await User.create({
        fullName: ["Group Owner", "Group Member", "Unrelated Member"][i],
        email: "extended-activity-" + i + "-" + nonce + "@example.com",
        phone: "088" + i + String(Date.now() + i).slice(-8),
        password, city: "Ikeja", state: "Lagos", isVerified: i === 0,
      }));
    }
    [owner, member, stranger] = accounts;
    const logins = await Promise.all(accounts.map((u) =>
      request(app).post("/api/auth/login").send({ identifier: u.email, password: "TestPass123!" })));
    expect(logins.every((r) => r.status === 200 && Boolean(r.body.token))).toBe(true);
    [ownerToken, memberToken, strangerToken] = logins.map((r) => r.body.token);
  });

  afterAll(async () => {
    await ActivityNotification.deleteMany({ recipient: { $in: [owner._id, member._id, stranger._id] } });
    await SaleInquiry.deleteMany({ $or: [{ seller: owner._id }, { buyer: member._id }] });
    await SaleItem.deleteMany({ _id: { $in: listings } });
    await Group.deleteMany({ _id: { $in: groups } });
    await User.deleteMany({ _id: { $in: [owner._id, member._id, stranger._id] } });
  });

  test("joining an open group notifies the creator once and checks membership", async () => {
    const group = await Group.create({
      name: "Extended Activity Group", category: "General",
      creator: owner._id, members: [owner._id],
      requiresVerifiedMembers: false, city: "Ikeja", state: "Lagos",
    });
    groups.push(group._id);
    const url = "/api/groups/" + group._id + "/join";
    const joined = await request(app).post(url).set(auth(memberToken)).send({});
    expect(joined.status).toBe(200);
    expect((await request(app).post(url).set(auth(memberToken)).send({})).status).toBe(200);
    const inbox = (await request(app).get("/api/notifications").set(auth(ownerToken))).body;
    const events = inbox.notifications.filter((entry) => entry.activityType === "group_join");
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("event");
    expect(events[0].groupId).toBe(String(group._id));
    expect(events[0].title).toMatch(/joined your group/i);
    expect((await request(app).get("/api/notifications").set(auth(memberToken))).body.notifications).toHaveLength(0);

    const readUrl = "/api/notifications/activity/" + events[0].id + "/read";
    expect((await request(app).patch(readUrl).set(auth(strangerToken))).status).toBe(404);
    expect((await request(app).patch(readUrl).set(auth(ownerToken))).status).toBe(200);
    expect((await request(app).get("/api/notifications/unread-count").set(auth(ownerToken))).body.unreadCount).toBe(0);
  });

  test("marketplace messages alert only the other participant, without leaking message text", async () => {
    const listing = await SaleItem.create({
      seller: owner._id, title: "Sample laptop listing", category: "Electronics",
      subcategory: "Computers", price: 90000, city: "Ikeja", state: "Lagos",
    });
    listings.push(listing._id);
    const sent = await request(app).post("/api/sales/" + listing._id + "/inquiries")
      .set(auth(memberToken)).send({ message: "Hello! Can I collect this computer tomorrow?" });
    expect(sent.status).toBe(201);
    const sellerInbox = (await request(app).get("/api/notifications").set(auth(ownerToken))).body;
    const event = sellerInbox.notifications.find((n) => n.activityType === "marketplace_message");
    expect(event.destination).toBe("sale");
    expect(event.type).toBe("event");
    expect(event.targetId).toBe(String(sent.body.threadId));
    expect(JSON.stringify(sellerInbox)).not.toContain("collect this computer tomorrow");
    expect((await request(app).get("/api/notifications").set(auth(strangerToken))).body.notifications).toHaveLength(0);

    const replied = await request(app).post("/api/sales/inquiries/" + sent.body.threadId + "/messages")
      .set(auth(ownerToken)).send({ message: "Sure, that's fine." });
    expect(replied.status).toBe(201);
    const buyerInbox = (await request(app).get("/api/notifications").set(auth(memberToken))).body.notifications;
    expect(buyerInbox.filter((n) => n.activityType === "marketplace_message")).toHaveLength(1);
    expect((await request(app).patch("/api/notifications/read-all").set(auth(memberToken))).status).toBe(200);
    expect((await request(app).get("/api/notifications/unread-count").set(auth(memberToken))).body.unreadCount).toBe(0);
  });

  test("provider and verification decisions have private read-state and navigation", async () => {
    await notifyActivity({ recipientId: member._id, type: "verification_review", status: "approved",
      dedupeKey: "verification-test:" + nonce });
    await notifyActivity({ recipientId: member._id, type: "provider_review", status: "rejected",
      dedupeKey: "provider-test:" + nonce });
    const inbox = (await request(app).get("/api/notifications").set(auth(memberToken))).body;
    const verification = inbox.notifications.find((n) => n.activityType === "verification_review");
    const provider = inbox.notifications.find((n) => n.activityType === "provider_review");
    expect(verification.title).toMatch(/approved/i);
    expect(verification.destination).toBe("verification");
    expect(provider.title).toMatch(/declined/i);
    expect(provider.destination).toBe("provider-apply");
    expect((await request(app).patch("/api/notifications/activity/" + verification.id + "/read")
      .set(auth(strangerToken))).status).toBe(404);
  });
});
