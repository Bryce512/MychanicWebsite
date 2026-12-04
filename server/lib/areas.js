/** City areas for the public mechanic map. No private contact fields. */

const AREAS = {
  pittsburgh: {
    id: "pittsburgh",
    label: "Pittsburgh",
    latitude: 40.440624,
    longitude: -79.995888,
    radiusMiles: 30,
    cities: ["pittsburgh"],
    states: ["pa", "pennsylvania"],
  },
  provo: {
    id: "provo",
    label: "Provo",
    latitude: 40.233844,
    longitude: -111.658534,
    radiusMiles: 30,
    cities: ["provo"],
    states: ["ut", "utah"],
  },
};

function milesBetween(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earth = 3958.8;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return earth * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function clean(value, max) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function numberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Public card only. Drops phone, email, documents, and street address. */
function publicMechanic(source) {
  const record = source && typeof source === "object" ? source : {};
  const latitude = numberOrNull(record.latitude);
  const longitude = numberOrNull(record.longitude);
  const rating = numberOrNull(record.rating) || 0;
  const reviewCount = numberOrNull(record.reviewCount) || 0;
  return {
    id: clean(record.id, 80),
    businessName: clean(record.businessName, 80),
    name: clean(record.name, 80),
    city: clean(record.city, 80),
    state: clean(record.state, 40),
    specialty: clean(record.specialty, 80),
    rating: rating > 0 ? Math.round(rating * 10) / 10 : 0,
    reviewCount: reviewCount > 0 ? Math.round(reviewCount) : 0,
    latitude,
    longitude,
  };
}

function matchesArea(mechanic, area) {
  const city = mechanic.city.toLowerCase();
  const state = mechanic.state.toLowerCase();
  if (area.cities.some((name) => city === name || city.includes(name))) {
    if (!state || area.states.includes(state)) return true;
  }
  if (
    mechanic.latitude == null ||
    mechanic.longitude == null
  ) {
    return false;
  }
  return (
    milesBetween(
      area.latitude,
      area.longitude,
      mechanic.latitude,
      mechanic.longitude,
    ) <= area.radiusMiles
  );
}

function mechanicsInArea(list, areaId) {
  const area = AREAS[areaId];
  if (!area) return [];
  const seen = new Set();
  const matches = [];
  (Array.isArray(list) ? list : []).forEach((item) => {
    const mechanic = publicMechanic(item);
    if (!mechanic.id || seen.has(mechanic.id)) return;
    if (!mechanic.businessName && !mechanic.name) return;
    if (!matchesArea(mechanic, area)) return;
    seen.add(mechanic.id);
    matches.push(mechanic);
  });
  return matches;
}

module.exports = {
  AREAS,
  milesBetween,
  publicMechanic,
  mechanicsInArea,
};
