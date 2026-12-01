const request = require("supertest");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const app = require("../src/index");
const User = require("../src/models/user");
const MagicLoginChallenge = require("../src/models/MagicLoginChallenge");
const AuthRequestThrottle = require("../src/models/AuthRequestThrottle");

jest.mock("../src/services/emailSender", () => ({
  sendMagicLoginEmail: jest.fn(async () => {}),
  sendPasswordResetEmail: jest.fn(async () => {}),
}));

const { sendMagicLoginEmail } = require("../src/services/emailSender");

describe("Passwordless email sign-in", () => {
  const unique = String(Date.now()) + "-" + Math.random().toString(36).slice(2, 9);
  const email = "magic-" + unique + "@example.com";
  const phone = "+1234" + String(Date.now()).slice(-9);
  const ip = "203.0.113.28";
  const requestLink = (address = email, addressIp = ip) =>
    request(app).post("/api/auth/magic/request").set("X-Forwarded-For", addressIp)
      .send({ email: address });
  const redeem = (link, addressIp = ip) => {
    const params = new URL(link).hash.slice(1);
    const values = new URLSearchParams(params);
    return request(app).post("/api/auth/magic/consume").set("X-Forwarded-For", addressIp)
      .send({ email: values.get("email"), token: values.get("magic_token") });
  };
  let userId;
  let oldConfig;

  beforeAll(async () => {
    oldConfig = {
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL,
      RESET_FRONTEND_URL: process.env.RESET_FRONTEND_URL,
    };
    process.env.RESEND_API_KEY = "test_resend_not_a_real_key";
    process.env.RESEND_FROM_EMAIL = "VerifiedNG <test@verifiedng.site>";
    process.env.RESET_FRONTEND_URL = "https://verifiedng.site";
    const user = await User.create({
      fullName: "Passwordless Test", email, phone,
      role: "provider", isVerified: true, country: "Ghana",
      password: await bcrypt.hash("SuperSecret123!", 10),
      tokenVersion: 0,
    });
    userId = user._id;
  });

  afterEach(() => { sendMagicLoginEmail.mockReset(); sendMagicLoginEmail.mockResolvedValue(); });

  afterAll(async () => {
    await MagicLoginChallenge.deleteMany({ userId });
    await User.deleteOne({ _id: userId });
    await AuthRequestThrottle.deleteMany({});
    for (const [key, value] of Object.entries(oldConfig)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  test("unknown email gets the same neutral response; no account or message created", async () => {
    const known = await requestLink("nonexistent-" + unique + "@example.com");
    expect(known.status).toBe(200);
    const ordinary = await requestLink();
    expect(ordinary.status).toBe(200);
    expect(known.body.message).toEqual(ordinary.body.message);
    expect(sendMagicLoginEmail).toHaveBeenCalledTimes(1);
    const { signInLink } = sendMagicLoginEmail.mock.calls[0][0];
    const parsed = new URL(signInLink);
    expect(parsed.pathname).toBe("/login");
    expect(parsed.search).toBe("");
    expect(parsed.hash).toContain("magic_token=");
    const token = new URLSearchParams(parsed.hash.slice(1)).get("magic_token");
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const item = await MagicLoginChallenge.findOne({ userId }).lean();
    expect(item.tokenHash).toBe(crypto.createHash("sha256").update(token).digest("hex"));
    expect(item.tokenHash).not.toBe(token);
    expect(item.expiresAt.getTime() - item.issuedAt.getTime()).toBe(10 * 60 * 1000);
  });

  test("cooldown stops repeated email and keeps original link active", async () => {
    const original = sendMagicLoginEmail.mock.calls[0]?.[0];
    // The previous test's link is still active; asking again must not re-send.
    const response = await requestLink();
    expect(response.status).toBe(200);
    expect(sendMagicLoginEmail).not.toHaveBeenCalled();
    if (original) {
      const redeemed = await redeem(original.signInLink);
      expect(redeemed.status).toBe(200);
    }
  });

  test("valid link signs in the existing provider once without changing verification or password", async () => {
    await MagicLoginChallenge.deleteMany({ userId });
    sendMagicLoginEmail.mockClear();
    expect((await requestLink()).status).toBe(200);
    const link = sendMagicLoginEmail.mock.calls[0][0].signInLink;
    const [first, second] = await Promise.all([redeem(link), redeem(link)]);
    expect([first.status, second.status].sort()).toEqual([200, 401]);
    const success = [first, second].find((entry) => entry.status === 200);
    expect(success.body.token).toBeTruthy();
    expect(success.body.user.role).toBe("provider");
    expect(success.body.user.isVerified).toBe(true);
    expect(success.body.user.country).toBe("Ghana");
    expect(await User.findOne({ email }).then((u) => bcrypt.compare("SuperSecret123!", u.password))).toBe(true);
    const signed = await request(app).get("/api/user/profile")
      .set("Authorization", "Bearer " + success.body.token);
    expect(signed.status).toBe(200);
    expect((await redeem(link)).status).toBe(401);
  });

  test("an expired link cannot be consumed", async () => {
    await MagicLoginChallenge.deleteMany({ userId });
    sendMagicLoginEmail.mockClear();
    await requestLink();
    const link = sendMagicLoginEmail.mock.calls[0][0].signInLink;
    await MagicLoginChallenge.updateOne({ userId }, { $set: { expiresAt: new Date(Date.now() - 10000) } });
    const denied = await redeem(link);
    expect(denied.status).toBe(401);
    expect(denied.body.token).toBeUndefined();
  });

  test("changing password invalidates an issued link", async () => {
    await MagicLoginChallenge.deleteMany({ userId });
    sendMagicLoginEmail.mockClear();
    await requestLink();
    const link = sendMagicLoginEmail.mock.calls[0][0].signInLink;
    await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
    const denied = await redeem(link);
    expect(denied.status).toBe(401);
    expect(denied.body.token).toBeUndefined();
    await User.updateOne({ _id: userId }, { $inc: { tokenVersion: -1 } });
  });

  test("email delivery failure responds generically but leaves no working link", async () => {
    await MagicLoginChallenge.deleteMany({ userId });
    sendMagicLoginEmail.mockClear();
    sendMagicLoginEmail.mockRejectedValueOnce(new Error("Testing Resend outage"));
    const response = await requestLink();
    expect(response.status).toBe(200);
    expect((await MagicLoginChallenge.findOne({ userId }))).toBeNull();
  });

  test("invalid link shape is rejected and does not log in", async () => {
    const response = await request(app).post("/api/auth/magic/consume")
      .send({ email, token: "not-a-real-magic-token" });
    expect(response.status).toBe(400);
    expect(response.body.token).toBeUndefined();
  });

  test("per-IP limit blocks further email requests, even for changing emails", async () => {
    const specialIp = "192.0.2.123";
    const status = [];
    for (let i = 0; i < 21; i++) {
      const response = await requestLink("unknown-" + i + unique + "@example.com", specialIp);
      status.push(response.status);
    }
    expect(status.slice(0, 20)).toEqual(Array(20).fill(200));
    expect(status[20]).toBe(429);
    expect(sendMagicLoginEmail).not.toHaveBeenCalled();
  });
});
