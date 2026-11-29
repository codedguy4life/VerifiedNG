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
module.exports = { recordActivity, clearReaction };
