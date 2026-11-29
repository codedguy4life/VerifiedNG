const ActivityNotification = require("../models/ActivityNotification");

async function recordActivity({ author, actor, post, group = null, type }) {
  // Authors never receive alerts for their own engagement.
  if (!author || !actor || String(author) === String(actor)) return;
  const data = { recipient: author, actor, post, type, occurredAt: new Date(), readAt: null };
  if (group) data.group = group;
  try {
    if (type.endsWith("_reaction")) {
      const dedupeKey = [type, post, actor].map(String).join(":");
      await ActivityNotification.findOneAndUpdate({ dedupeKey }, { $set: data }, { upsert: true, new: true });
    } else {
      await ActivityNotification.create(data);
    }
  } catch (error) {
    // A notification failure must never turn a successful comment/reaction into an error.
    console.error("Activity notification:", error);
  }
}

async function clearReaction({ actor, post, type }) {
  try {
    const dedupeKey = [type, post, actor].map(String).join(":");
    await ActivityNotification.deleteOne({ dedupeKey });
  } catch (error) { console.error("Clear reaction notification:", error); }
}

const mongoose = require("mongoose");
const User = require("../models/user");

// New event types are additive. PR #17 post and group interactions continue
// using recordActivity/clearReaction with their existing IDs and deep links.
const eventTypes = {
  group_join: ["joined your group", "groups", "Open your group to see its members."],
  marketplace_message: ["sent you a marketplace message", "sale", "Open the marketplace inbox to reply."],
};

async function notifyActivity({ recipientId, actorId = null, type, targetId = null, groupId = null, dedupeKey, status }) {
  if (!mongoose.isValidObjectId(recipientId) || !dedupeKey ||
    !["group_join", "marketplace_message", "verification_review", "provider_review"].includes(type)) return;
  if (actorId && String(recipientId) === String(actorId)) return;
  try {
    let title, message, destination;
    if (type === "verification_review" || type === "provider_review") {
      if (!["approved", "rejected"].includes(status)) return;
      title = "Your " + (type === "verification_review" ? "verification" : "provider") + " application was " +
        (status === "approved" ? "approved" : "declined");
      message = "Open your application to see the review decision.";
      destination = type === "verification_review" ? "verification" : "provider-apply";
    } else {
      const actor = mongoose.isValidObjectId(actorId)
        ? await User.findById(actorId).select("fullName").lean() : null;
      const [verb, target, details] = eventTypes[type];
      title = String(actor?.fullName || "Someone").trim().slice(0, 70) + " " + verb;
      message = details;
      destination = target;
    }
    await ActivityNotification.findOneAndUpdate(
      { dedupeKey: String(dedupeKey).slice(0, 180) },
      { $set: { recipient: recipientId, actor: mongoose.isValidObjectId(actorId) ? actorId : null,
        type, title, message, destination,
        targetId: mongoose.isValidObjectId(targetId) ? targetId : null,
        group: mongoose.isValidObjectId(groupId) ? groupId : null,
        occurredAt: new Date(), readAt: null } },
      { upsert: true, new: true, runValidators: true },
    );
  } catch (error) {
    // Business actions have already been committed; alert errors are secondary.
    console.error("Extended activity notification:", type, error.code || error.name);
  }
}

module.exports = { recordActivity, clearReaction, notifyActivity };
