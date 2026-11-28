import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy policy" };
export const dynamic = "force-static";

/**
 * Privacy policy written against the Australian Privacy Principles (Privacy Act 1988). Template for the MVP —
 * have it reviewed before launch and update the overseas-recipient list if providers change.
 */
export default function PrivacyPage() {
  return (
    <>
      <h1>Privacy policy</h1>
      <p>Last updated: 28 November 2026</p>
      <p>
        This policy explains how MoveQuote handles personal information under the Privacy Act 1988 (Cth) and
        the Australian Privacy Principles (APPs). When a removalist company uses MoveQuote to quote your move,
        the company decides why your information is collected; MoveQuote handles it on the company&apos;s
        behalf.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          Customers: name, mobile number, email (if given), addresses, moving date, access details, photos of
          rooms, an optional voice note and its transcript, and the items you confirm.
        </li>
        <li>
          Companies: business and contact details, account email, billing details (handled by Stripe), and
          usage information.
        </li>
        <li>Technical: IP address and device information used for security and to prevent abuse.</li>
      </ul>
      <p>
        Please don&apos;t photograph people, documents or anything you don&apos;t want the company to see.
      </p>

      <h2>Why we use it</h2>
      <ul>
        <li>To prepare, review and send your moving quote, and to let the company contact you about it.</li>
        <li>
          To identify and count furniture in photos (automated analysis) and estimate volume, time and price.
          A person at the company reviews and approves every quote.
        </li>
        <li>To run, secure and improve the service, and to bill companies.</li>
      </ul>
      <p>We don&apos;t sell personal information or use customer photos for advertising.</p>

      <h2>Who we share it with (including overseas)</h2>
      <p>We use service providers to run MoveQuote. Some store or process data outside Australia:</p>
      <ul>
        <li>Hosting and database (Vercel, Supabase) — Australia/United States.</li>
        <li>
          AI image and voice analysis (Anthropic, Google, Deepgram or OpenAI) — United States. Photos and
          transcripts are sent only to produce your quote and are not used to train their models under our
          agreements.
        </li>
        <li>SMS (Twilio) and email (Resend) — United States.</li>
        <li>Payments (Stripe) — companies only.</li>
        <li>Error monitoring (Sentry) — configured not to collect personal details.</li>
      </ul>
      <p>
        We take reasonable steps (APP 8) to ensure these providers protect information consistently with the
        APPs.
      </p>

      <h2>Security and retention</h2>
      <ul>
        <li>
          Photos and voice notes are stored privately and shown only through links that expire within minutes.
        </li>
        <li>Each company can only access its own quotes.</li>
        <li>
          Photos and voice recordings are deleted automatically: after 30 days on the Basic plan (and during
          the trial), 1 year on Pro and 3 years on Enterprise. The written quote and inventory are kept as
          business records.
        </li>
        <li>Your photo link expires after 14 days; the link to view a quote after 30 days.</li>
      </ul>

      <h2>Access, correction and deletion</h2>
      <p>
        You can ask the removalist company that sent you the link to access, correct or delete your
        information, or contact us at privacy@movequote.example and we&apos;ll help. We respond within 30
        days.
      </p>

      <h2>Complaints</h2>
      <p>
        Contact privacy@movequote.example first. If you&apos;re not satisfied with our response, you can
        complain to the Office of the Australian Information Commissioner (OAIC) at oaic.gov.au.
      </p>
    </>
  );
}
