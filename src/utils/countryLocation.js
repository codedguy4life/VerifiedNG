// Older records predate the country field and belong to Nigeria.
// Use the fallback ONLY for records with no country, never for a different country.
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const normalizedCountry = (value) => String(value || "Nigeria").trim().toLowerCase();

function sameCountry(left, right) {
  return normalizedCountry(left) === normalizedCountry(right);
}

function countryFilter(field, country) {
  const value = String(country || "Nigeria").trim();
  const match = { [field]: new RegExp("^" + escapeRegex(value) + "$", "i") };
  if (normalizedCountry(value) !== "nigeria") return match;
  return { $or: [match, { [field]: { $exists: false } }] };
}

module.exports = { sameCountry, countryFilter };
