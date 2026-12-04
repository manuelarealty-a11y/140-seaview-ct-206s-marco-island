// "Similar condos" comparison strip — live MLS listings in the same
// price band as this unit, so a visitor who likes this condo can
// compare it with what else is on the market right now and contact
// Manuela about any of them.
//
// Comparison only: one small feed query (the cheapest condos in one
// city, one price band, 2+ bedrooms). No search form, no search page.
//
// Graceful failure is deliberate: if the feed is not configured yet
// (no SIMPLYRETS env vars) or the call fails or nothing matches, this
// returns null and the section simply does not render — the rest of
// the page is untouched, with no error and no placeholder listings.
import { getSimilarListings, type Listing } from "@/lib/idx";
import { BrNotice } from "@/components/br-notice";

// Feed MLS id of this unit (verified live Dec 4, 2026 — the feed
// carries 140 Seaview Ct #206S as MLS #242557555), plus the full unit
// address as a second exclusion guard, so this unit never appears in
// its own comparison list. Other Admiralty units are legitimate
// comparables and are NOT excluded — only this exact unit is.
const EXCLUDE_MLS = "242557555";
const EXCLUDE_ADDRESS = "140 Seaview Ct #206S";

function formatRooms(l: Listing): string | null {
  const parts: string[] = [];
  if (l.beds != null && l.beds > 0) parts.push(`${l.beds} bd`);
  if (l.baths != null && l.baths > 0) parts.push(`${l.baths} ba`);
  if (l.sqft != null && l.sqft > 0) parts.push(`${l.sqft.toLocaleString("en-US")} sq ft`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function contactHref(l: Listing): string {
  const subject = `I'm interested in ${l.address} (MLS #${l.mlsNumber})`;
  const body =
    `Hi Manuela,\n\nI'm interested in ${l.address}, ${l.city} — $${l.price.toLocaleString("en-US")} (MLS #${l.mlsNumber}). Please contact me with more information.\n\nName:\nPhone:`;
  return `mailto:manuelarealty@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export async function SimilarHomes() {
  let result;
  try {
    result = await getSimilarListings({
      city: "Marco Island",
      kind: "condo",
      minPrice: 600000,
      maxPrice: 725000,
      minBeds: 2,
      // If the primary range yields fewer than 10 condos, keep raising
      // the maximum above $725K until there are 10 (min never moves,
      // condos only).
      maxStep: 100000,
      maxCap: 1500000,
      excludeMls: EXCLUDE_MLS,
      excludeAddress: EXCLUDE_ADDRESS,
      limit: 10,
    });
  } catch {
    return null;
  }
  if (result.status !== "live" || result.listings.length === 0) return null;
  const listings = result.listings;

  return (
    <section className="bg-white px-6 py-20 md:px-14">
      <div className="mx-auto max-w-6xl">
        <p className="text-sm font-semibold uppercase tracking-widest text-emerald-700">
          Similar condos
        </p>
        <h2 className="mt-2 font-serif text-3xl text-slate-900 md:text-4xl">
          Similar condos on Marco Island
        </h2>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-slate-600">
          Interested in one of these? Contact Manuela — she will show you
          any of them.
        </p>

        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {listings.map((l) => {
            const rooms = formatRooms(l);
            return (
              <article
                key={l.mlsNumber}
                className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-100"
              >
                {l.photo ? (
                  // Plain <img>: feed photos live on a CloudFront domain,
                  // and next/image only serves allowlisted hosts.
                  <img
                    src={l.photo}
                    alt={`${l.address}, ${l.city}`}
                    loading="lazy"
                    className="h-52 w-full object-cover"
                  />
                ) : (
                  <div className="flex h-52 w-full items-center justify-center bg-slate-100 text-sm text-slate-400">
                    Photo coming soon
                  </div>
                )}
                <div className="px-5 py-4">
                  <p className="font-serif text-xl font-bold text-slate-900">
                    ${l.price.toLocaleString("en-US")}
                  </p>
                  <p className="mt-1 font-semibold text-slate-800">{l.address}</p>
                  <p className="text-sm text-slate-600">{l.city}</p>
                  {rooms && <p className="mt-2 text-sm text-slate-600">{rooms}</p>}
                  <p className="mt-1 text-xs text-slate-500">MLS #{l.mlsNumber}</p>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <a
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-semibold text-emerald-700 hover:text-emerald-600"
                    >
                      View this home →
                    </a>
                    <a
                      href={contactHref(l)}
                      className="rounded-full bg-slate-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
                    >
                      Contact Manuela
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <BrNotice />
      </div>
    </section>
  );
}
