const mongoose = require("mongoose");
const User = require("../models/user");

const publicProviderFields =
  "_id fullName profilePhoto category rating reviewCount jobs experienceYears city state country availability skills bio price per isVerified createdAt";

const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getProviders = async (req, res) => {
  try {
    const { category, state, country, search, location } = req.query;

    let query = { role: "provider" };

    if (category) {
      query.category = { $regex: escapeRegex(category), $options: "i" };
    }

    if (state) {
      query.state = { $regex: escapeRegex(state), $options: "i" };
    }
    if (typeof country === "string" && country.trim()) {
      if (country.length > 80) return res.status(400).json({ message: "Country is too long." });
      query.$and = [{ $or: [{ country: new RegExp("^" + escapeRegex(country.trim()) + "$", "i") }, ...(country.trim().toLowerCase() === "nigeria" ? [{ country: { $exists: false } }] : [])] }];
    }

    if (typeof location === "string" && location.trim()) {
      if (location.length > 80) return res.status(400).json({ message: "Location is too long." });
      const safeLocation = escapeRegex(location.trim());
      query.$or = [
        { city: { $regex: safeLocation, $options: "i" } },
        { state: { $regex: safeLocation, $options: "i" } },
        { country: { $regex: safeLocation, $options: "i" } },
      ];
    }

    if (typeof search === "string" && search.trim()) {
      if (search.length > 80) return res.status(400).json({ message: "Search is too long." });
      // Match everyday job names to the categories used in provider profiles.
      const aliases = {
        electrician: ["electrical", "electrician", "wiring", "solar"],
        plumber: ["plumbing", "plumber", "pipes"],
        mechanic: ["auto mechanic", "mechanic", "automobile"],
        photographer: ["photography", "photographer"],
        tailor: ["tailoring", "tailor", "fashion"],
        baker: ["catering", "baking", "baker"],
        caterer: ["catering", "caterer", "cooking"],
        cleaner: ["cleaning", "cleaner"],
        developer: ["programming", "developer", "web"],
        programmer: ["programming", "developer"],
        designer: ["graphic designer", "design"],
        tutor: ["tutoring", "tutor", "teacher"],
      };
      const phrase = search.trim().toLowerCase();
      const terms = [phrase, ...(aliases[phrase] || [])];
      const safeSearch = terms.map(escapeRegex).join("|");
      query.$and = [...(query.$and || []), {
        $or: [
          { fullName: { $regex: safeSearch, $options: "i" } },
          { category: { $regex: safeSearch, $options: "i" } },
          { bio: { $regex: safeSearch, $options: "i" } },
          { skills: { $regex: safeSearch, $options: "i" } },
        ],
      }];
    }

    const providers = await User.find(query)
      .select(publicProviderFields)
      .sort({ createdAt: -1 });

    res.status(200).json({ providers });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

const getProviderById = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: "Provider not found" });
    }

    const provider = await User.findOne({
      _id: req.params.id,
      role: "provider",
    }).select(publicProviderFields);

    if (!provider) {
      return res.status(404).json({ message: "Provider not found" });
    }

    res.status(200).json({ provider });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

const getCategoryCounts = async (req, res) => {
  try {
    const counts = await User.aggregate([
      { $match: { role: "provider" } },
      { $group: { _id: "$category", count: { $sum: 1 } } },
    ]);

    const result = {};
    counts.forEach((c) => {
      if (c._id) result[c._id] = c.count;
    });

    res.status(200).json({ counts: result });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

module.exports = { getProviders, getProviderById, getCategoryCounts };
