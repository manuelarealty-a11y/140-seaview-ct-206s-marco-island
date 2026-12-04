// NABOR Broker Reciprocity (§2(i)) notice — required on every page
// that shows IDX data, including the "Similar homes" comparison strip.
// Full notice text lives in lib/idx.ts (BR_NOTICE).
//
// The "BR House" logo: no official logo file is shipped with the
// NABOR agreement or the SimplyRETS feed, so the mark below is a
// simple house badge drawn inline and hyperlinked to
// https://www.naplesarea.com/ (the Naples Area Board of REALTORS®).
// If NABOR supplies an official logo file, swap this badge for it —
// the link target stays the same.
import { BR_NOTICE } from "@/lib/idx";

export function BrNotice() {
  return (
    <div className="mt-8 border-t border-slate-200 pt-6">
      <a
        href="https://www.naplesarea.com/"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="BR House logo — Naples Area Board of REALTORS"
        title="BR House logo — Naples Area Board of REALTORS"
        className="mb-3 inline-flex items-center gap-2"
      >
        <svg
          width="34"
          height="34"
          viewBox="0 0 34 34"
          role="img"
          aria-label="BR House logo"
          className="shrink-0"
        >
          <rect x="1" y="1" width="32" height="32" rx="4" fill="#ffffff" stroke="#1e293b" strokeWidth="1.5" />
          <path
            d="M7 17 L17 8 L27 17 M9.5 15.5 V26 H24.5 V15.5"
            fill="none"
            stroke="#1e293b"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <text x="17" y="24.5" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#1e293b" fontFamily="sans-serif">
            BR
          </text>
        </svg>
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">BR House</span>
      </a>
      <p className="text-xs leading-relaxed text-slate-500">{BR_NOTICE}</p>
    </div>
  );
}
