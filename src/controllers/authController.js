const User = require("../models/user");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");
const { sendPasswordResetEmail } = require("../services/emailSender");

const buildAuthToken = (user) =>
  jwt.sign(
    {
      id: user._id,
      email: user.email,
      role: user.role,
      tokenVersion: user.tokenVersion || 0,
    },
    process.env.JWT_SECRET,
    { expiresIn: "7d" },
  );

const createAccount = async (req, res, role) => {
  try {
    const {
      fullName,
      email,
      password,
      phone,
      category,
      bio,
      skills,
      state,
      city,
      country,
      voucherName,
      voucherPhone,
      profilePhoto,
      availability,
      experienceYears,
      price,
      per,
    } = req.body;

    if (![fullName, email, password, phone].every((value) => typeof value === "string" && value.trim())) {
      return res.status(400).json({ message: "Please fill in all required fields" });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ message: "Password must be between 8 and 128 characters" });
    }
    if (fullName.trim().length > 100 || email.trim().length > 200 || phone.trim().length > 30) {
      return res.status(400).json({ message: "Some account details are too long" });
    }

    const hasReference = Boolean(voucherName || voucherPhone);
    if (hasReference && (typeof voucherName !== "string" || !voucherName.trim() ||
        typeof voucherPhone !== "string" || !voucherPhone.trim() ||
        voucherName.length > 100 || voucherPhone.length > 30 ||
        req.body.referenceConsent !== true)) {
      return res.status(400).json({ message: "Please check your reference details and confirm they agreed to be contacted." });
    }

    // Older clients may omit country; the updated signup forms collect it.
    if (country !== undefined && (typeof country !== "string" || !country.trim() || country.trim().length > 80)) {
      return res.status(400).json({ message: "Choose a valid country (80 characters or fewer)." });
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();

    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      return res.status(400).json({
        message: "That email is already in use",
      });
    }

    const existingPhone = await User.findOne({ phone: cleanPhone });
    if (existingPhone) {
      return res.status(400).json({
        message: "That phone number is already in use",
      });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const newUser = await User.create({
      fullName,
      email: cleanEmail,
      password: hashedPassword,
      phone: cleanPhone,
      role,
      termsAcceptedAt: req.body.termsAccepted === true ? new Date() : null,
      category: category || "",
      bio: bio || "",
      skills: skills || [],
      state: state || "",
      city: city || "",
      country: typeof country === "string" ? country.trim() : "Nigeria",
      voucherName: voucherName || "",
      voucherPhone: voucherPhone || "",
      referenceConsentAt: hasReference ? new Date() : null,
      profilePhoto: profilePhoto || "",
      availability: availability || "offline",
      experienceYears: Number(experienceYears) || 0,
      price: price || "",
      per: per || "/job",
    });

    const token = buildAuthToken(newUser);

    res.status(201).json({
      message: "Account created successfully!",
      token,
      user: {
        id: newUser._id,
        fullName: newUser.fullName,
        email: newUser.email,
        role: newUser.role,
        profilePhoto: newUser.profilePhoto,
        category: newUser.category,
        phone: newUser.phone,
        state: newUser.state,
        city: newUser.city,
        country: newUser.country,
        availability: newUser.availability,
        experienceYears: newUser.experienceYears,
        price: newUser.price,
        per: newUser.per,
        rating: newUser.rating,
        reviewCount: newUser.reviewCount,
        jobs: newUser.jobs,
        createdAt: newUser.createdAt,
      },
    });
  } catch (error) {
    if (error?.code === 11000) {
      if (error.keyPattern?.email) {
        return res.status(400).json({
          message: "That email is already in use",
        });
      }

      if (error.keyPattern?.phone) {
        return res.status(400).json({
          message: "That phone number is already in use",
        });
      }
    }

    res.status(500).json({ message: "Server error" });
  }
};

// ─── CUSTOMER REGISTER ───
// The public register endpoint never accepts a role from the browser.
const register = async (req, res) => createAccount(req, res, "customer");

// ─── PROVIDER REGISTER ───

// Provider signup must never grant this role to arbitrary visitors.
// A configured invitation is verified only on the server. If not configured, fail closed.
const registerProvider = async (req, res) => {
  const expected = process.env.PROVIDER_INVITE_CODE;
  const supplied = req.body?.inviteCode;
  if (!expected || typeof supplied !== "string" ||
    Buffer.byteLength(supplied) !== Buffer.byteLength(expected) ||
    !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
    return res.status(403).json({ message: "Provider registration requires an invitation from VerifiedNG." });
  }
  return createAccount(req, res, "provider");
};

// ─── LOGIN ───
const login = async (req, res) => {
  try {
    const { identifier, password } = req.body;

    if (!identifier || !password) {
      return res.status(400).json({
        message: "Please provide email/phone and password",
      });
    }

    const cleanIdentifier = identifier.trim();
    const query = cleanIdentifier.includes("@")
      ? { email: cleanIdentifier.toLowerCase() }
      : { phone: cleanIdentifier };

    const user = await User.findOne(query);

    if (!user) {
      return res.status(400).json({
        message: "Invalid email/phone or password",
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      return res.status(400).json({
        message: "Invalid email/phone or password",
      });
    }

    const now = new Date();

    await User.findByIdAndUpdate(user._id, {
      $inc: { loginCount: 1 },
      lastLogin: now,
      $push: {
        loginHistory: {
          $each: [now],
          $slice: -10,
        },
      },
    });

    const token = buildAuthToken(user);

    res.status(200).json({
      message: "Login successful!",
      token,
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        category: user.category,
        bio: user.bio,
        state: user.state,
        city: user.city,
        country: user.country || "Nigeria",
        phone: user.phone,
        profilePhoto: user.profilePhoto,
        rating: user.rating || 0,
        reviewCount: user.reviewCount || 0,
        jobs: user.jobs || 0,
        loginCount: (user.loginCount || 0) + 1,
        lastLogin: now,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// ─── FORGOT PASSWORD ───
const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body || {};
    if (typeof email !== "string" || !/^\S+@\S+\.\S+$/.test(email.trim()) || email.length > 200) {
      return res.status(400).json({ message: "Please provide a valid email address." });
    }
    // Check mail configuration for all addresses before querying user records.
    // This avoids revealing account existence through different errors.
    if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) {
      return res.status(503).json({
        message: "Password reset emails are temporarily unavailable. Please try again later.",
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: cleanEmail });

    if (!user) {
      return res.status(200).json({
        message: "If that email exists we have sent a reset link.",
      });
    }

    const resetToken = crypto.randomBytes(32).toString("hex");
    const resetTokenHash = crypto
      .createHash("sha256")
      .update(resetToken)
      .digest("hex");
    const resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000);

    await User.findByIdAndUpdate(user._id, {
      resetToken: resetTokenHash,
      resetTokenExpiry,
    });

    // The classic homepage is static; send password resets to the React account route.
    const frontendUrl = (process.env.RESET_FRONTEND_URL || "https://verifiedng.site").replace(/[/]$/, "");
    const resetLink = frontendUrl + "/reset-password?reset_token=" + encodeURIComponent(resetToken) + "&email=" + encodeURIComponent(cleanEmail);

    try {
      await sendPasswordResetEmail({ recipient: cleanEmail, resetLink });
    } catch (mailError) {
      // An undelivered reset link must not remain active in the database.
      await User.updateOne(
        { _id: user._id, resetToken: resetTokenHash },
        { $set: { resetToken: null, resetTokenExpiry: null } },
      );
      console.error("Password reset email delivery failed:", mailError.code || mailError.name || "MAIL_ERROR");
      return res.status(503).json({
        message: "Password reset emails are temporarily unavailable. Please try again later.",
      });
    }

    res.status(200).json({
      message: "If that email exists we have sent a reset link.",
    });
  } catch (error) {
    console.log("Forgot password error:", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

// ─── RESET PASSWORD ───
const resetPassword = async (req, res) => {
  try {
    const { email, token, newPassword } = req.body;

    if (!email || !token || !newPassword) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        message: "Password must be at least 8 characters",
      });
    }

    const tokenHash = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    const user = await User.findOne({
      email: email.trim().toLowerCase(),
      resetToken: tokenHash,
      resetTokenExpiry: { $gt: new Date() },
    });

    if (!user) {
      return res.status(400).json({
        message:
          "Reset link is invalid or has expired. Please request a new one.",
      });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    await User.findByIdAndUpdate(user._id, {
      $set: {
        password: hashedPassword,
        resetToken: null,
        resetTokenExpiry: null,
      },
      $inc: { tokenVersion: 1 },
    });

    res.status(200).json({
      message: "Password reset successfully! You can now log in.",
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = {
  register,
  registerProvider,
  login,
  forgotPassword,
  resetPassword,
};
