const request = require("supertest");
const app = require("../src/index");
const User = require("../src/models/user");
const CommunityPost = require("../src/models/CommunityPost");
const SaleItem = require("../src/models/SaleItem");
const Group = require("../src/models/NeighbourhoodGroup");

describe("International accounts and country-scoped community access", () => {
  const suffix = String(Date.now()) + String(Math.floor(Math.random() * 999999));
  const ids = [], posts = [], listings = [], groups = [];
  const token = {};
  const accounts = {};
  const header = (name) => ({ Authorization: "Bearer " + token[name] });

  async function signup(name, country, number) {
    const body = {
      fullName: name + " Country Test", email: "global-" + name + "-" + suffix + "@example.com",
      phone: "+1555" + suffix.slice(-7) + number, password: "StrongPass123!",
      city: "Springfield", state: "Central Region", termsAccepted: true,
    };
    if (country) body.country = country;
    const response = await request(app).post("/api/auth/register").send(body);
    expect(response.status).toBe(201);
    expect(response.body.token).toBeTruthy();
    accounts[name] = response.body.user;
    token[name] = response.body.token;
    ids.push(response.body.user.id);
    return response;
  }

  beforeAll(async () => {
    await signup("ghana", "Ghana", "1");
    await signup("canada", "Canada", "2");
    await signup("legacy", null, "3");
  });

  afterAll(async () => {
    await Group.deleteMany({ _id: { $in: groups } });
    await SaleItem.deleteMany({ _id: { $in: listings } });
    await CommunityPost.deleteMany({ _id: { $in: posts } });
    await User.deleteMany({ _id: { $in: ids } });
  });

  test("new accounts save their own country; old clients retain Nigeria fallback", async () => {
    expect(accounts.ghana.country).toBe("Ghana");
    expect(accounts.canada.country).toBe("Canada");
    expect(accounts.legacy.country).toBe("Nigeria");
    const profile = await request(app).put("/api/user/profile").set(header("ghana"))
      .send({ country: "Ghana", state: "Central Region", city: "Springfield" });
    expect(profile.status).toBe(200);
    expect(profile.body.user.country).toBe("Ghana");
    const invalid = await request(app).put("/api/user/profile").set(header("ghana")).send({ country: "" });
    expect(invalid.status).toBe(400);
  });

  test("local-only posts never cross country boundaries even if city and state match", async () => {
    const privatePost = await request(app).post("/api/community/posts").set(header("ghana"))
      .send({ text: "country-scope-private " + suffix, audience: "local" });
    expect(privatePost.status).toBe(201);
    const postId = privatePost.body.post._id;
    posts.push(postId);
    expect(privatePost.body.post.location.country).toBe("Ghana");
    const direct = await request(app).get("/api/community/posts/" + postId).set(header("canada"));
    expect(direct.status).toBe(404);
    const canadaFeed = await request(app).get("/api/community/feed?scope=for-you").set(header("canada"));
    expect(canadaFeed.status).toBe(200);
    expect(canadaFeed.body.posts.map((p) => String(p._id))).not.toContain(String(postId));
    const canadaSearch = await request(app).get("/api/community/search?q=country-scope-private").set(header("canada"));
    expect(canadaSearch.status).toBe(200);
    expect(canadaSearch.body.posts.map((p) => String(p._id))).not.toContain(String(postId));
    expect((await request(app).get("/api/community/posts/" + postId).set(header("ghana"))).status).toBe(200);

    const publicPost = await request(app).post("/api/community/posts").set(header("ghana"))
      .send({ text: "country-scope-public " + suffix, audience: "national" });
    expect(publicPost.status).toBe(201);
    posts.push(publicPost.body.post._id);
    expect((await request(app).get("/api/community/posts/" + publicPost.body.post._id).set(header("canada"))).status).toBe(200);
  });

  test("international marketplace stores seller country and original currency", async () => {
    const created = await request(app).post("/api/sales").set(header("ghana"))
      .send({ title: "International example desk", category: "Home & Furniture",
        subcategory: "Furniture", price: 250, currency: "GHS" });
    expect(created.status).toBe(201);
    listings.push(created.body.item._id);
    expect(created.body.item.country).toBe("Ghana");
    expect(created.body.item.currency).toBe("GHS");

    const matching = await request(app).get("/api/sales?country=Ghana&currency=GHS").set(header("canada"));
    expect(matching.status).toBe(200);
    expect(matching.body.items.map((i) => String(i._id))).toContain(String(created.body.item._id));
    const excluded = await request(app).get("/api/sales?country=Canada&currency=GHS").set(header("canada"));
    expect(excluded.status).toBe(200);
    expect(excluded.body.items.map((i) => String(i._id))).not.toContain(String(created.body.item._id));
    const invalid = await request(app).post("/api/sales").set(header("ghana"))
      .send({ title: "Invalid currency example", category: "Other", price: 100, currency: "$" });
    expect(invalid.status).toBe(400);
  });

  test("verified members can create a group in any country", async () => {
    await User.updateOne({ _id: ids[0] }, { $set: { isVerified: true } });
    const created = await request(app).post("/api/groups").set(header("ghana"))
      .send({ name: "International Study Circle " + suffix.slice(-5), description: "Open member group", requiresVerifiedMembers: false });
    expect(created.status).toBe(201);
    const id = created.body.group._id;
    groups.push(id);
    const saved = await Group.findById(id);
    expect(saved.country).toBe("Ghana");
  });
});
