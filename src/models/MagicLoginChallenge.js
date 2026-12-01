const mongoose = require("mongoose");

// Only SHA-256 hashes are persisted. A link is valid once and for ten minutes.
const magicLoginChallengeSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
  tokenHash: { type: String, required: true, unique: true },
  tokenVersion: { type: Number, default: 0 },
  issuedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
}, { versionKey: false });

magicLoginChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("MagicLoginChallenge", magicLoginChallengeSchema);
