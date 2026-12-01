const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const User = require("../models/user");
const MagicLoginChallenge = require("../models/MagicLoginChallenge");
const AuthRequestThrottle = require("../models/AuthRequestThrottle");
const { sendMagicLoginEmail } = require("../services/emailSender");

const EXPIRES_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 2 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const GENERIC_RESPONSE = "If that email is registered, we'll send a sign-in link. Check your inbox.";

const validEmail = (value) =>
  typeof value === "string" && value.length <= 200 &&
  /^\S+@\S+\.\S+$/.test(value.trim());

// Each limiter key includes the action and a keyed digest of the requesting IP.
// Mongo aggregation update atomically increments and rolls over a 15-minute window.
async function withinRateLimit(req, purpose, limit) {
  const now = new Date();
  const until = new Date(now.getTime() + RATE_WINDOW_MS);
  const address = String(req.ip || req.socket?.remoteAddress || "unknown");
  const key = crypto.createHmac("sha256", process.env.JWT_SECRET)
    .update("magic:" + purpose + ":" + address).digest("hex");
  const inWindow = { $gt: ["$expiresAt", now] };
  const doc = await AuthRequestThrottle.findOneAndUpdate(
    { key },
    [{ $set: {
      count: { $cond: [inWindow, { $add: [{ $ifNull: ["$count", 0] }, 1] }, 1] },
      expiresAt: { $cond: [inWindow, "$expiresAt", until] },
    } }],
    { upsert: true, new: true },
  );
  return doc.count <= limit;
}

async function issueLinkForUser(user) {
  const now = new Date();
  const lastAllowed = new Date(now.getTime() - RESEND_COOLDOWN_MS);
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const record = {
    tokenHash, issuedAt: now, expiresAt: new Date(now.getTime() + EXPIRES_MS),
    tokenVersion: user.tokenVersion || 0,
  };
  // Replace older links atomically; a fresh link invalidates its predecessor.
  const updated = await MagicLoginChallenge.findOneAndUpdate(
    { userId: user._id, issuedAt: { $lte: lastAllowed } },
    { $set: record }, { new: true },
  );
  if (!updated) {
    try { await MagicLoginChallenge.create({ userId: user._id, ...record }); }
    catch (error) {
      // Existing link still in its cooldown window or a concurrent request won.
      if (error.code === 11000) return null;
      throw error;
    }
  }
  return { token, tokenHash };
}

const requestMagicLink = async (req, res) => {
  const { email } = req.body || {};
  if (!validEmail(email)) return res.status(400).json({ message: "Enter a valid email address." });
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL || !process.env.JWT_SECRET) {
    return res.status(503).json({ message: "Email sign-in is temporarily unavailable. Try your password or Google." });
  }
  try {
    if (!(await withinRateLimit(req, "request", 20))) {
      return res.status(429).json({ message: "Too many sign-in link requests. Please try again later." });
    }
    const cleanEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: cleanEmail });
    if (!user) return res.status(200).json({ message: GENERIC_RESPONSE });

    const challenge = await issueLinkForUser(user);
    if (challenge) {
      const frontendUrl = (process.env.RESET_FRONTEND_URL || "https://verifiedng.site").replace(/\/$/, "");
      const link = new URL("/login", frontendUrl);
      // Fragment is not sent in HTTP requests, browser Referer headers, or server logs.
      link.hash = new URLSearchParams({ magic_token: challenge.token, email: cleanEmail }).toString();
      try {
        await sendMagicLoginEmail({ recipient: cleanEmail, signInLink: link.toString() });
      } catch (error) {
        await MagicLoginChallenge.deleteOne({ userId: user._id, tokenHash: challenge.tokenHash });
        console.error("Magic link email delivery failed:", error.code || error.name || "MAIL_ERROR");
        // Generic response avoids leaking account existence when email delivery fails.
      }
    }
    return res.status(200).json({ message: GENERIC_RESPONSE });
  } catch (error) {
    console.error("Magic link request failed:", error.code || error.name || "UNKNOWN");
    return res.status(503).json({ message: "Email sign-in is temporarily unavailable. Please try again." });
  }
};

const consumeMagicLink = async (req, res) => {
  const { email, token } = req.body || {};
  if (!validEmail(email) || typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ message: "This sign-in link is invalid or has expired. Request another." });
  }
  try {
    if (!(await withinRateLimit(req, "consume", 40))) {
      return res.status(429).json({ message: "Too many sign-in attempts. Please try again later." });
    }
    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user) return res.status(401).json({ message: "This sign-in link is invalid or has expired. Request another." });
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    // findOneAndDelete is atomic: only one parallel request can consume this link.
    const challenge = await MagicLoginChallenge.findOneAndDelete({
      userId: user._id, tokenHash, expiresAt: { $gt: new Date() },
    });
    if (!challenge || challenge.tokenVersion !== (user.tokenVersion || 0)) {
      return res.status(401).json({ message: "This sign-in link is invalid or has expired. Request another." });
    }
    const now = new Date();
    await User.updateOne({ _id: user._id }, {
      $inc: { loginCount: 1 }, lastLogin: now,
      $push: { loginHistory: { $each: [now], $slice: -10 } },
    });
    const signed = jwt.sign({
      id: user._id, email: user.email, role: user.role,
      tokenVersion: user.tokenVersion || 0,
    }, process.env.JWT_SECRET, { expiresIn: "7d" });
    return res.status(200).json({
      message: "Login successful!", token: signed,
      user: {
        id: user._id, fullName: user.fullName, email: user.email,
        role: user.role, category: user.category, bio: user.bio,
        isVerified: Boolean(user.isVerified), phone: user.phone,
        state: user.state, city: user.city, country: user.country || "Nigeria",
        profilePhoto: user.profilePhoto, rating: user.rating || 0,
        reviewCount: user.reviewCount || 0, jobs: user.jobs || 0,
        loginCount: (user.loginCount || 0) + 1, lastLogin: now,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    console.error("Magic link sign-in failed:", error.code || error.name || "UNKNOWN");
    return res.status(503).json({ message: "Email sign-in is temporarily unavailable. Please try again." });
  }
};

module.exports = { requestMagicLink, consumeMagicLink };
