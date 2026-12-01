const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/user");

// Google Identity Services popup code flow. Client secret and Google access tokens
// never reach the frontend. Restrict the redirect origin to known, configured apps.
const FIXED_ORIGINS = [
  "https://verifiedng.site", "https://www.verifiedng.site",
  "https://verified-ng-ten.vercel.app",
  "http://localhost:5173", "http://127.0.0.1:5173",
  "http://localhost:5500", "http://127.0.0.1:5500",
];
const allowedOrigins = () => new Set([
  ...FIXED_ORIGINS,
  ...(process.env.GOOGLE_ALLOWED_ORIGINS || "").split(",").map((o) => o.trim()).filter(Boolean),
]);

const publicUser = (user, count = user.loginCount || 0, last = user.lastLogin) => ({
  id: user._id, fullName: user.fullName, email: user.email, role: user.role,
  profilePhoto: user.profilePhoto, category: user.category, bio: user.bio,
  phone: user.phone, country: user.country || "Nigeria", state: user.state,
  city: user.city, isVerified: Boolean(user.isVerified),
  rating: user.rating || 0, reviewCount: user.reviewCount || 0,
  jobs: user.jobs || 0, loginCount: count, lastLogin: last, createdAt: user.createdAt,
});

const signSession = (user) => jwt.sign({
  id: user._id, email: user.email, role: user.role, tokenVersion: user.tokenVersion || 0,
}, process.env.JWT_SECRET, { expiresIn: "7d" });

async function recordLogin(user) {
  const now = new Date();
  await User.updateOne({ _id: user._id }, {
    $inc: { loginCount: 1 }, lastLogin: now,
    $push: { loginHistory: { $each: [now], $slice: -10 } },
  });
  return { message: "Login successful!", token: signSession(user),
    user: publicUser(user, (user.loginCount || 0) + 1, now) };
}

function configError(req, res) {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.JWT_SECRET) {
    res.status(503).json({ message: "Google sign-in is not configured yet." });
    return true;
  }
  const origin = req.get("origin");
  if (req.get("x-requested-with") !== "XMLHttpRequest" || !origin || !allowedOrigins().has(origin)) {
    res.status(403).json({ message: "Google sign-in request was not allowed." });
    return true;
  }
  return false;
}

async function googleIdentity(req) {
  const code = req.body?.code;
  if (typeof code !== "string" || code.length < 10 || code.length > 4096) {
    const error = new Error("Google did not provide a valid authorization code.");
    error.status = 400;
    throw error;
  }
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: req.get("origin"), grant_type: "authorization_code",
    }),
  });
  if (!response.ok) {
    const error = new Error("Google could not complete sign-in. Please try again.");
    error.status = 401;
    throw error;
  }
  const tokens = await response.json();
  if (typeof tokens.access_token !== "string") {
    const error = new Error("Google did not provide a valid sign-in response.");
    error.status = 401;
    throw error;
  }
  // Google's UserInfo endpoint validates the access token; the authorization-code
  // exchange was bound to our Google client ID, secret and the approved origin.
  const details = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: "Bearer " + tokens.access_token },
  });
  if (!details.ok) {
    const error = new Error("Google could not verify the account.");
    error.status = 401;
    throw error;
  }
  const claims = await details.json();
  if (!claims.sub || typeof claims.sub !== "string" || claims.sub.length > 200 ||
      claims.email_verified !== true || typeof claims.email !== "string" ||
      !/^\S+@\S+\.\S+$/.test(claims.email) || claims.email.length > 200) {
    const error = new Error("Use a Google account with a verified email address.");
    error.status = 401;
    throw error;
  }
  return {
    sub: claims.sub,
    email: claims.email.trim().toLowerCase(),
    name: String(claims.name || claims.email.split("@")[0]).trim().slice(0, 100),
  };
}

function sendError(res, error) {
  if (error.status) return res.status(error.status).json({ message: error.message });
  if (error.code === 11000) {
    return res.status(409).json({ message: "This account or phone number is already registered." });
  }
  console.error("Google authentication failed:", error.code || error.name || "UNKNOWN");
  return res.status(503).json({ message: "Google sign-in is temporarily unavailable. Try again later." });
}

async function googleLogin(req, res) {
  if (configError(req, res)) return;
  try {
    const identity = await googleIdentity(req);
    const user = await User.findOne({ googleSub: identity.sub });
    if (user) return res.json(await recordLogin(user));

    // A matching email alone must NOT link an existing password or provider
    // account. The member first signs in normally, then links Google in settings.
    const existing = await User.exists({ email: identity.email });
    if (existing) return res.status(409).json({
      code: "LINK_GOOGLE",
      message: "This email already has a VerifiedNG account. Sign in with your password first, then connect Google in Settings.",
    });

    const signupToken = jwt.sign({
      purpose: "google-signup", sub: identity.sub,
      email: identity.email, name: identity.name,
    }, process.env.JWT_SECRET, {
      expiresIn: "10m", audience: "google-signup", issuer: "verifiedng-auth",
    });
    return res.json({ requiresSignup: true, signupToken,
      name: identity.name, email: identity.email });
  } catch (error) { return sendError(res, error); }
}

async function completeGoogleSignup(req, res) {
  if (configError(req, res)) return;
  try {
    const { signupToken, phone, country, state, city, termsAccepted } = req.body || {};
    if (typeof signupToken !== "string" || signupToken.length > 5000) {
      return res.status(400).json({ message: "Google signup session has expired. Try Google again." });
    }
    let identity;
    try {
      identity = jwt.verify(signupToken, process.env.JWT_SECRET, {
        algorithms: ["HS256"], audience: "google-signup", issuer: "verifiedng-auth",
      });
    } catch {
      return res.status(401).json({ message: "Google signup session has expired. Try Google again." });
    }
    if (identity.purpose !== "google-signup" || typeof identity.sub !== "string" ||
      typeof identity.email !== "string" || typeof identity.name !== "string") {
      return res.status(401).json({ message: "Google signup session is invalid." });
    }
    if (termsAccepted !== true) return res.status(400).json({ message: "Accept the Terms and Privacy Policy to join." });
    if (typeof phone !== "string" || phone.trim().length < 7 || phone.trim().length > 30 ||
      !/^\+?[0-9][0-9 ()-]{5,29}$/.test(phone.trim())) {
      return res.status(400).json({ message: "Enter a valid phone number with the country code." });
    }
    if (typeof country !== "string" || !country.trim() || country.trim().length > 80) {
      return res.status(400).json({ message: "Enter your country to continue." });
    }
    for (const value of [state, city]) {
      if (value !== undefined && (typeof value !== "string" || value.trim().length > 80)) {
        return res.status(400).json({ message: "State or city must be 80 characters or fewer." });
      }
    }
    if (await User.exists({ $or: [{ email: identity.email }, { googleSub: identity.sub }, { phone: phone.trim() }] })) {
      return res.status(409).json({ message: "This account or phone number is already registered. Sign in instead." });
    }
    const password = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
    const user = await User.create({
      fullName: identity.name, email: identity.email, googleSub: identity.sub,
      phone: phone.trim(), country: country.trim(), state: (state || "").trim(),
      city: (city || "").trim(), password, role: "customer",
      termsAcceptedAt: new Date(),
    });
    return res.status(201).json(await recordLogin(user));
  } catch (error) { return sendError(res, error); }
}

async function linkGoogle(req, res) {
  if (configError(req, res)) return;
  try {
    const identity = await googleIdentity(req);
    const user = await User.findById(req.user.id);
    if (!user) return res.status(401).json({ message: "Please sign in again." });
    if (identity.email !== user.email) {
      return res.status(409).json({ message: "Use the Google account with the same email as your VerifiedNG account." });
    }
    if (user.googleSub && user.googleSub !== identity.sub) {
      return res.status(409).json({ message: "A different Google account is already connected." });
    }
    const taken = await User.exists({ googleSub: identity.sub, _id: { $ne: user._id } });
    if (taken) return res.status(409).json({ message: "This Google account is connected to another account." });
    if (!user.googleSub) await User.updateOne({ _id: user._id, googleSub: { $exists: false } },
      { $set: { googleSub: identity.sub } });
    return res.json({ linked: true, message: "Google is now connected. You can use it to sign in next time." });
  } catch (error) { return sendError(res, error); }
}

async function googleStatus(req, res) {
  const user = await User.findById(req.user.id).select("googleSub").lean();
  return user ? res.json({ linked: Boolean(user.googleSub) }) :
    res.status(401).json({ message: "Please sign in again." });
}

module.exports = { googleLogin, completeGoogleSignup, linkGoogle, googleStatus };
