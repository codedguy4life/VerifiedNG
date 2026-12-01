const request = require("supertest");
const app = require("../src/index");
const User = require("../src/models/user");

describe("Google login, registration and safe account linking", () => {
  const suffix = Date.now() + "-" + Math.floor(Math.random() * 100000);
  const origin = "https://verifiedng.site";
  const headers = { Origin: origin, "X-Requested-With": "XMLHttpRequest" };
  const old = {};
  let oldFetch;
  let google;
  const ids = [];
  const googleAuth = (path = "/api/auth/google") =>
    request(app).post(path).set(headers).send({ code: "mock-google-code-unique-1234567" });

  beforeAll(async () => {
    for (const key of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "JWT_SECRET"]) old[key] = process.env[key];
    process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "test-secret";
    process.env.JWT_SECRET = old.JWT_SECRET || "test_secret_for_google_auth_only";
    oldFetch = global.fetch;
    google = { sub: "google-" + suffix, email: "google-" + suffix + "@gmail.com", email_verified: true, name: "Google Member" };
    global.fetch = jest.fn(async (url, opts) => {
      if (url === "https://oauth2.googleapis.com/token") {
        const params = new URLSearchParams(opts.body);
        expect(params.get("client_id")).toBe(process.env.GOOGLE_CLIENT_ID);
        expect(params.get("client_secret")).toBe(process.env.GOOGLE_CLIENT_SECRET);
        expect(params.get("redirect_uri")).toBe(origin);
        expect(params.get("grant_type")).toBe("authorization_code");
        return { ok: true, json: async () => ({ access_token: "fake-access-token" }) };
      }
      if (url === "https://openidconnect.googleapis.com/v1/userinfo") {
        expect(opts.headers.Authorization).toBe("Bearer fake-access-token");
        return { ok: true, json: async () => ({ ...google }) };
      }
      throw Error("Unexpected external fetch URL");
    });
  });

  afterAll(async () => {
    global.fetch = oldFetch;
    for (const key of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "JWT_SECRET"]) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
    await User.deleteMany({ _id: { $in: ids } });
  });

  test("missing CSRF marker or untrusted origin is rejected before Google requests", async () => {
    const one = await request(app).post("/api/auth/google").set("Origin", origin)
      .send({ code: "mock-google-code-unique-1234567" });
    const two = await request(app).post("/api/auth/google")
      .set("Origin", "https://phishing.example")
      .set("X-Requested-With", "XMLHttpRequest")
      .send({ code: "mock-google-code-unique-1234567" });
    expect(one.status).toBe(403);
    expect(two.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("new Google sign-in requires phone, country and terms; never permits provider self-approval", async () => {
    const first = await googleAuth();
    expect(first.status).toBe(200);
    expect(first.body.requiresSignup).toBe(true);
    expect(first.body.email).toBe(google.email);
    expect(first.body.token).toBeUndefined();

    const bad = await request(app).post("/api/auth/google/complete").set(headers)
      .send({ signupToken: first.body.signupToken, phone: "+233555" + String(Date.now()).slice(-7), country: "Ghana", role: "provider", termsAccepted: false });
    expect(bad.status).toBe(400);

    const done = await request(app).post("/api/auth/google/complete").set(headers)
      .send({ signupToken: first.body.signupToken, phone: "+233555" + String(Date.now()).slice(-7),
        country: "Ghana", state: "Greater Accra", city: "Accra",
        role: "provider", isVerified: true, termsAccepted: true });
    expect(done.status).toBe(201);
    expect(done.body.user.role).toBe("customer");
    expect(done.body.user.isVerified).toBe(false);
    expect(done.body.user.country).toBe("Ghana");
    ids.push(done.body.user.id);

    const again = await googleAuth();
    expect(again.status).toBe(200);
    expect(again.body.token).toBeTruthy();
    expect(String(again.body.user.id)).toBe(String(done.body.user.id));
    const record = await User.findById(done.body.user.id);
    expect(record.googleSub).toBe(google.sub);
    expect(record.password.startsWith("$2")).toBe(true);
    const status = await request(app).get("/api/auth/google/status")
      .set("Authorization", "Bearer " + again.body.token);
    expect(status.body.linked).toBe(true);
  });

  test("password accounts are not auto-linked by a Google email match", async () => {
    google = { sub: "linked-" + suffix, email: "existing-" + suffix + "@gmail.com", email_verified: true, name: "Existing Member" };
    const created = await request(app).post("/api/auth/register").send({
      fullName: "Existing Member", email: google.email, phone: "+155" + String(Date.now()).slice(-8),
      password: "StrongPass123!", country: "Canada",
    });
    expect(created.status).toBe(201);
    ids.push(created.body.user.id);
    const refused = await googleAuth();
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("LINK_GOOGLE");
    expect(refused.body.token).toBeUndefined();
    const existing = await User.findById(created.body.user.id);
    expect(existing.googleSub).toBeUndefined();
    const anon = await googleAuth("/api/auth/google/link");
    expect(anon.status).toBe(401);
    const linked = await request(app).post("/api/auth/google/link").set(headers)
      .set("Authorization", "Bearer " + created.body.token)
      .send({ code: "mock-google-code-unique-1234567" });
    expect(linked.status).toBe(200);
    expect(linked.body.linked).toBe(true);

    const withGoogle = await googleAuth();
    expect(withGoogle.status).toBe(200);
    expect(withGoogle.body.user.id).toBe(created.body.user.id);
    expect(withGoogle.body.user.country).toBe("Canada");

    const normal = await request(app).post("/api/auth/login").send({
      identifier: google.email, password: "StrongPass123!",
    });
    expect(normal.status).toBe(200);
  });

  test("a different Google email cannot be connected to an existing account", async () => {
    const existing = await User.findById(ids.at(-1));
    google = { sub: "wrong-" + suffix, email: "different-" + suffix + "@gmail.com", email_verified: true, name: "Other" };
    const login = await request(app).post("/api/auth/login")
      .send({ identifier: existing.email, password: "StrongPass123!" });
    const linked = await request(app).post("/api/auth/google/link").set(headers)
      .set("Authorization", "Bearer " + login.body.token)
      .send({ code: "mock-google-code-unique-1234567" });
    expect(linked.status).toBe(409);
    expect((await User.findById(existing._id)).googleSub).not.toBe(google.sub);
  });

  test("unverified Google emails are refused", async () => {
    google = { sub: "unverified-" + suffix, email: "unverified-" + suffix + "@gmail.com",
      email_verified: false, name: "Unverified" };
    const response = await googleAuth();
    expect(response.status).toBe(401);
    expect(response.body.token).toBeUndefined();
  });
});
