// Minimal SimplyRETS client for the "Similar homes" comparison strip.
// Ported from naplesrealestate.sale lib/idx.ts (Dec 3, 2026) — only what
// the comparison section needs. No search form, no search page, no search
// UI: one small feed query per page (one API call, 50 cheapest in the
// price band), so SimplyRETS usage stays light.
//
// The feed needs SIMPLYRETS_API_KEY and SIMPLYRETS_API_SECRET as Vercel
// env vars (production) on THIS project. Until they are added,
// getSimilarListings returns `pending` and the section hides itself —
// the page renders normally, with no error and no placeholder listings.
// The values live only as Vercel env vars; they cannot be read or copied
// via the API, and no credential value is written anywhere here.
//
// FIELD-NAME CAVEAT (verified against the SimplyRETS demo API Dec 3,
// 2026): live responses carry the raw MLS sub-type under `subTypeText`,
// NOT under the `subTypeRaw` name the spec documents — mapProperty
// therefore reads `subTypeRaw ?? subTypeText`, so the manufactured /
// non-home backstop works on the real field name.

export type Listing = {
  mlsNumber: string;
  address: string;
  city: string;
  price: number;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  photo: string | null;
  url: string;
  listDate: string | null;
};

export type IdxResult =
  | { status: "pending"; listings: []; total: 0 }
  | { status: "live"; listings: Listing[]; total: number; rangeUsed: { minPrice: number; maxPrice: number } };

export type SimilarFilters = {
  city: string;
  // Which kind of home: single-family homes only ("home") or condos
  // only ("condo"). Enforced client-side in mapProperty from the
  // feed's own subtype fields — NOT via the API `type` parameter
  // (see the note in getSimilarListings).
  kind: "home" | "condo";
  minPrice: number;
  maxPrice: number;
  minBeds?: number;
  // The main property, so it never appears in its own comparison list.
  // Both are checked: the feed MLS id (exact) and the street address
  // (normalised, so "Rd" vs "Road" and "#206S" punctuation do not matter).
  excludeMls?: string;
  excludeAddress?: string;
  // How many homes to show. Defaults to 10.
  limit?: number;
  // Fallback range (optional): if the primary range yields fewer than
  // `limit` comparables, query this range instead (same kind, same
  // city). Only one range is ever used — never both at once, and never
  // the wrong property kind.
  fallbackMinPrice?: number;
  fallbackMaxPrice?: number;
  // If the (fallback) range still yields fewer than `limit`, extend
  // the maximum upward by this step and re-query, until `limit` is
  // reached or `maxCap` is hit. The minimum never moves — only the
  // maximum extends. Defaults: step $100,000, cap $1,500,000.
  maxStep?: number;
  maxCap?: number;
};

const SIMPLYRETS_API = "https://api.simplyrets.com/properties";

// The detail page for a listing lives on the main site (manuelarealty.com);
// the listing sites have no /listings route of their own, so the card link
// is absolute. The MLS number comes from the feed itself, so the detail
// page always finds it (verified live Dec 4, 2026).
const DETAIL_BASE = "https://manuelarealty.com/listings";

// Minimal shape of a SimplyRETS property (docs.simplyrets.com). Fields
// may be null — especially photos, which can take up to 48h to sync
// after activation — so every access below is defensive.
type SimplyRetsProperty = {
  mlsId?: string | number | null;
  listPrice?: number | string | null;
  address?: {
    full?: string | null;
    street?: string | null;
    city?: string | null;
    state?: string | null;
    postalCode?: string | null;
  } | null;
  property?: {
    bedrooms?: number | null;
    bathsFull?: number | null;
    bathsHalf?: number | null;
    bathrooms?: number | null;
    area?: number | null;
    type?: string | null;
    subType?: string | null;
    subTypeRaw?: string | null;
    subTypeText?: string | null;
  } | null;
  photos?: string[] | null;
  listDate?: string | null;
};

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function mapProperty(p: SimplyRetsProperty, kind: "home" | "condo"): Listing | null {
  if (p == null || typeof p !== "object") return null;
  const mlsNumber = p.mlsId != null ? String(p.mlsId) : "";
  const price = toNumber(p.listPrice);
  if (!mlsNumber || price == null) return null;

  const addr = p.address ?? {};
  const street = addr.street ?? "";
  const city = addr.city ?? "";
  const full = addr.full ?? [street, city, addr.state, addr.postalCode].filter(Boolean).join(", ");
  const address = street || full;

  const prop = p.property ?? {};
  // Homes only, by the feed's own type field: Residential / Condominium
  // (codes RES / CND). Rentals, multifamily, commercial, land and farm
  // are not in Manuela's plan (Alfred, Dec 2, 2026: "no commercial, no
  // land"). A missing type still passes through rather than guessing.
  // NOTE: both RES and CND pass here by design — the home-vs-condo
  // split happens below (filters.kind), because the feed types condos
  // as Residential and only the subtype tells them apart.
  const propType = typeof prop.type === "string" ? prop.type.trim().toLowerCase() : "";
  const HOME_TYPES = new Set(["res", "residential", "cnd", "condominium"]);
  if (propType !== "" && !HOME_TYPES.has(propType)) return null;
  if (price < 25000) return null;
  // Second check, the sub-type: the MLS types some land, dock and
  // multifamily listings as Residential, so anything in this set is not
  // a home for sale, whatever its top-level type says.
  const NON_HOME_SUBTYPES = new Set([
    "manufacturedhome", "manufacturedonland", // manufactured homes
    "duplex", "triplex", "quadruplex", "apartment", // multifamily / investment
    "boatslip", "deededparking", // not a dwelling
    "timeshare", // a week, not a home
  ]);
  const subType = typeof prop.subType === "string" ? prop.subType.trim().toLowerCase().replace(/\s+/g, "") : "";
  const rawText =
    typeof prop.subTypeRaw === "string"
      ? prop.subTypeRaw.toLowerCase()
      : typeof prop.subTypeText === "string"
        ? prop.subTypeText.toLowerCase()
        : "";
  const rawNorm = rawText.replace(/\s+/g, "");
  // Unit designator in the street address ("#101", "#C1", "Unit 5",
  // "Apt 3"): the property is a unit in a complex, not a detached home.
  const hasUnitNumber =
    /#\s*[A-Za-z0-9]|\b(?:unit|apt\.?|apartment|suite)\s+[A-Za-z0-9]/i.test(address);
  if (NON_HOME_SUBTYPES.has(subType) || NON_HOME_SUBTYPES.has(rawNorm) || rawText.includes("manufactured")) return null;
  // Home vs condo, by the feed's own subtype fields. PROBE EVIDENCE
  // (Dec 4, 2026 — 50 records, Marco Island $675K–$900K): the NABOR
  // feed types condos as Residential (so the API `type=Residential`
  // returns both homes and condos, and `type=Condominium` returns
  // nothing). Real NABOR condos carry subType/subTypeRaw null and
  // subTypeText "High Rise (8+)" / "Mid Rise (4-7)" / "Low Rise (1-3)"
  // — the building's height band, with no "condo" anywhere. Real
  // single-family homes carry subType "SingleFamilyResidence" /
  // subTypeText "Single Family Residence". So the discriminator is the
  // "Rise" band in the raw subtype text; the "condo" checks stay as a
  // fallback for any record that does use the word. A listing whose
  // kind does not match is dropped.
  const isCondo =
    propType === "condominium" ||
    propType === "cnd" ||
    subType.includes("condo") ||
    rawNorm.includes("condo") ||
    rawText.includes("condo") ||
    rawNorm.includes("rise") ||
    // Attached villas are condo-style units in a complex (unit number
    // in the address, condo association). Verified live Dec 4, 2026:
    // 210 Waterside CIR #201 calls itself a "waterfront condominium"
    // in its own remarks, yet the feed types it subTypeText "Villa
    // Attached" — no "condo", no "Rise" — so it slipped through until
    // this check. Detached villas are not caught (only "attached").
    rawNorm.includes("villaattached") ||
    // Townhouses are attached units in a complex, not detached homes.
    // Verified live Dec 4, 2026: 919 Huron CT #101 is a townhouse in
    // Pelican Perch (subType "Townhouse", no "condo", no "Rise") and
    // leaked onto the homes-only page until this check.
    subType.includes("townhouse") ||
    rawNorm.includes("townhouse") ||
    // BACKSTOP — a unit number in the street address means a unit in a
    // complex (condo, villa or townhouse), never a detached
    // single-family home. Catches any subtype the feed uses that the
    // checks above do not name. A detached home's street address
    // carries no unit designator.
    hasUnitNumber;
  if (kind === "home" && isCondo) return null;
  if (kind === "condo" && !isCondo) return null;
  // Land and boat slips also arrive typed Residential with no dwelling
  // at all — no bedrooms, no bathrooms, no living area. A real home
  // always has at least one of the three.
  const beds = toNumber(prop.bedrooms);
  const bathsFull = toNumber(prop.bathsFull) ?? 0;
  const bathsHalf = toNumber(prop.bathsHalf) ?? 0;
  const baths =
    toNumber(prop.bathrooms) ?? (bathsFull > 0 || bathsHalf > 0 ? bathsFull + (bathsHalf > 0 ? 0.5 : 0) : null);
  const sqft = toNumber(prop.area);
  if ((beds ?? 0) === 0 && (baths ?? 0) === 0 && (sqft ?? 0) === 0) return null;

  const photos = Array.isArray(p.photos) ? p.photos.filter((u) => typeof u === "string" && u.length > 0) : [];

  return {
    mlsNumber,
    address,
    city,
    price,
    beds,
    baths,
    sqft,
    photo: photos.length > 0 ? photos[0] : null,
    url: `${DETAIL_BASE}/${encodeURIComponent(mlsNumber)}`,
    listDate: typeof p.listDate === "string" ? p.listDate : null,
  };
}

function simplyRetsAuth(): string | null {
  const key = process.env.SIMPLYRETS_API_KEY;
  const secret = process.env.SIMPLYRETS_API_SECRET;
  if (!key || !secret) return null;
  return `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}`;
}

// One retry on a transient failure. A single SimplyRETS call
// occasionally fails (5xx / dropped connection); a 4xx is definitive
// and is returned at once, not retried.
async function fetchWithRetry(url: string, init: RequestInit): Promise<Response | null> {
  let last: Response | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, init);
      if (res.ok) return res;
      last = res;
      if (res.status < 500) return res;
      console.error(`SimplyRETS API error (attempt ${attempt}/2): ${res.status} ${res.statusText}`);
    } catch (err) {
      console.error(`SimplyRETS API request failed (attempt ${attempt}/2):`, err);
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 600));
  }
  return last;
}

// Normalise a street address for comparison: lowercase, collapse common
// suffix variants (Road -> Rd, Avenue -> Ave, ...), strip punctuation.
// So "1066 Ruppert Road" and "1066 Ruppert Rd" compare equal, and
// "140 Seaview Ct #206S" matches the feed's "140 Seaview CT #206S".
function normalizeAddress(addr: string): string {
  return addr
    .toLowerCase()
    .replace(/\broad\b/g, "rd")
    .replace(/\bavenue\b/g, "ave")
    .replace(/\bstreet\b/g, "st")
    .replace(/\bcourt\b/g, "ct")
    .replace(/\bdrive\b/g, "dr")
    .replace(/\bboulevard\b/g, "blvd")
    .replace(/\blane\b/g, "ln")
    .replace(/[^a-z0-9]/g, "");
}

// One small feed query per range: the cheapest comparables in one city,
// one kind, one price band. getSimilarListings runs the range ladder
// below (primary, then an optional fallback range, then extending the
// maximum upward) so the section shows up to `limit` comparables.
// Returns `pending` when the credentials are missing, the API errors,
// or nothing matches — the section then hides itself instead of
// rendering an empty or broken strip. Never throws.
export async function getSimilarListings(filters: SimilarFilters): Promise<IdxResult> {
  const auth = simplyRetsAuth();
  if (!auth) return { status: "pending", listings: [], total: 0 };
  const limit = Math.min(50, Math.max(1, filters.limit ?? 10));
  const maxStep = filters.maxStep ?? 100000;
  const maxCap = filters.maxCap ?? 1500000;

  // A single range query. Returns the matching comparables (already
  // kind-filtered, city-checked, main property excluded), cheapest
  // first, up to `limit`. Returns [] on any failure — the caller
  // treats an empty result as "try the next range", not as an error.
  // (Arrow function, not a declaration: `auth` is narrowed to string
  // by the check above, and a hoisted declaration would lose that.)
  const queryRange = async (minPrice: number, maxPrice: number): Promise<Listing[]> => {
    try {
      const params = new URLSearchParams();
      // ALWAYS "Residential": the NABOR feed types condos as Residential
      // (subType "Condominium"), so this is the only `type` value that
      // returns results — `type=Condominium` returns nothing (verified
      // live Dec 4, 2026: the Admiralty query came back empty). The
      // home-vs-condo split is done client-side in mapProperty via
      // filters.kind, using the feed's own subtype fields.
      params.set("type", "Residential");
      params.set("cities", filters.city);
      params.set("minprice", String(minPrice));
      params.set("maxprice", String(maxPrice));
      params.set("sort", "listprice");
      params.set("limit", "50");
      if (filters.minBeds) params.set("minbeds", String(filters.minBeds));
      const res = await fetchWithRetry(`${SIMPLYRETS_API}?${params.toString()}`, {
        headers: { Authorization: auth, Accept: "application/json" },
        // Comparison data changes slowly — revalidate hourly, not every
        // 5 minutes like the search pages. Keeps feed usage light.
        next: { revalidate: 3600 },
      });
      if (!res || !res.ok) {
        if (res) console.error(`SimplyRETS API error: ${res.status} ${res.statusText}`);
        return [];
      }
      const data: unknown = await res.json();
      if (!Array.isArray(data)) {
        console.error("SimplyRETS API returned a non-array response");
        return [];
      }
      const excludeAddr = filters.excludeAddress ? normalizeAddress(filters.excludeAddress) : "";
      return data
        .map((p) => mapProperty(p, filters.kind))
        .filter((l): l is Listing => l !== null)
        // Guard: drop anything outside the scope city, even if the API
        // returned it. The API returns cities in upper case, so compare
        // case-insensitively.
        .filter((l) => l.city.trim().toLowerCase() === filters.city.toLowerCase())
        // Never show the main property in its own comparison list.
        .filter((l) => l.mlsNumber !== (filters.excludeMls ?? ""))
        .filter((l) => !excludeAddr || normalizeAddress(l.address) !== excludeAddr)
        .slice(0, limit);
    } catch (err) {
      console.error("SimplyRETS API request failed:", err);
      return [];
    }
  };

  // Range ladder — only ONE range is ever used at a time, never a
  // merge of two ranges, and never the wrong property kind:
  //  1. Primary range. If it yields `limit` comparables, use it.
  //  2. Fallback range (if configured). If the primary is short, use
  //     the fallback range instead.
  //  3. Extend the maximum upward by `maxStep` and re-query, until
  //     `limit` is reached or `maxCap` is hit. The minimum never
  //     moves — only the maximum extends.
  // Whatever the last range yields is what shows (even if fewer than
  // `limit`); an empty result hides the section.
  let usedMin = filters.minPrice;
  let usedMax = filters.maxPrice;
  let listings = await queryRange(usedMin, usedMax);
  if (listings.length < limit && filters.fallbackMinPrice != null && filters.fallbackMaxPrice != null) {
    usedMin = filters.fallbackMinPrice;
    usedMax = filters.fallbackMaxPrice;
    listings = await queryRange(usedMin, usedMax);
  }
  let guard = 0;
  while (listings.length < limit && usedMax < maxCap && guard < 20) {
    guard++;
    usedMax = Math.min(maxCap, usedMax + maxStep);
    listings = await queryRange(usedMin, usedMax);
  }
  if (listings.length === 0) return { status: "pending", listings: [], total: 0 };
  return { status: "live", listings, total: listings.length, rangeUsed: { minPrice: usedMin, maxPrice: usedMax } };
}

// ---------------------------------------------------------------------------
// NABOR Broker Reciprocity (§2(i)) notice — REQUIRED on every page that
// shows IDX data (search results, community listings, detail pages, and
// this comparison strip). The generic "Listings courtesy of M.L.S. of
// Naples, Inc." line is NOT a substitute — the full text below is what
// §2(i) requires, with the Participant firm name ("Manuela Realty")
// filled in and the "BR House" logo rendered beside it
// (components/br-notice.tsx, hyperlinked to https://www.naplesarea.com/).
// ---------------------------------------------------------------------------

// BR License Number: Manuela's Florida Real Estate (broker) License No.
// BK3216655 — confirmed by Cody Reichert (SimplyRETS) Dec 4, 2026: the
// §2(i) number is the participant's state-issued license, not a NABOR
// agreement ID.
export const BR_LICENSE_NUMBER = "BK3216655";

export const BR_FIRM_NAME = "Manuela Realty";

export const BR_NOTICE =
  `The data relating to real estate for sale displayed on this Website comes in part from the Broker Reciprocity Program (BR Program) of M.L.S. of Naples, Inc., under License No. ${BR_LICENSE_NUMBER || "[LICENSE NUMBER]"}. ` +
  `Properties listed with brokerage firms other than ${BR_FIRM_NAME} are marked with the "BR House" logo. ` +
  `Detailed information about such properties includes in clear, conspicuous, written or verbal identification of the name of the brokerage firm under which the participant operates and the email address or phone number provided by the listing participant in a readily visible color and typeface, except as otherwise provided for in this policy (e.g., displays of minimal information). ` +
  `All electronic display of IDX information conducted pursuant to this policy must comply with state law and regulations, and MLS rules. ` +
  `Any display of IDX information must be controlled by the participant, including the ability to comply with this policy and applicable MLS rules. (Amended 05/17) ` +
  `The properties displayed may not be all the properties listed with brokerage firms participating in the M.L.S. of Naples, Inc. BR Program, or contained in the database compilation of the M.L.S. of Naples, Inc.`;
