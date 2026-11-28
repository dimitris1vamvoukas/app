import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms of service" };
export const dynamic = "force-static";

/** Plain-English terms. Template for the MVP — have them reviewed by an Australian lawyer before launch. */
export default function TermsPage() {
  return (
    <>
      <h1>Terms of service</h1>
      <p>Last updated: 28 November 2026</p>

      <h2>1. Who we are</h2>
      <p>
        MoveQuote provides software that helps removalist businesses (&ldquo;companies&rdquo;) prepare moving
        quotes from photos supplied by their customers. MoveQuote is not a removalist and does not provide
        moving services.
      </p>

      <h2>2. Quotes are estimates approved by the company</h2>
      <ul>
        <li>
          The inventory, volume, time and price produced by the software are <strong>estimates</strong>{" "}
          generated from photos and information supplied by the customer, including with the help of
          artificial intelligence.
        </li>
        <li>
          Every quote is reviewed, edited and approved by the removalist company before it is sent. The
          company, not MoveQuote, is responsible for the quote and for the move.
        </li>
        <li>
          Unless the company states otherwise, the time shown is an estimate and the final charge is based on
          the actual hours worked at the hourly rate shown, plus any fixed fee. Items not shown in the photos,
          or access different from what was described, may change the time required.
        </li>
      </ul>

      <h2>3. Company accounts and subscriptions</h2>
      <ul>
        <li>
          Plans are billed weekly in Australian dollars. Prices exclude GST, which is added to each invoice.
        </li>
        <li>
          New accounts get a 14-day free trial. After the trial a paid plan is needed to create new quote
          requests.
        </li>
        <li>
          Each plan includes a weekly number of quote requests (resetting Monday 00:00 Sydney time).
          Enterprise plans are charged $2 + GST for each request beyond the included number.
        </li>
        <li>
          You can cancel any time from the billing portal; the plan stays active until the end of the paid
          week. Fees already paid are not refundable except where required by the Australian Consumer Law.
        </li>
        <li>
          Companies must have their customers&apos; consent to contact them by SMS and email, and must comply
          with the Spam Act 2003 (Cth) and the Privacy Act 1988 (Cth) when using the service.
        </li>
      </ul>

      <h2>4. Acceptable use</h2>
      <p>
        Don&apos;t use the service for anything unlawful, to upload content you have no right to share, or to
        try to access another company&apos;s data. We may suspend accounts that put the service or other users
        at risk.
      </p>

      <h2>5. Liability</h2>
      <p>
        Nothing in these terms excludes rights you have under the Australian Consumer Law. To the extent
        permitted by law, MoveQuote is not liable for losses arising from a quote, a move, or a company&apos;s
        use of the estimates, and our total liability is limited to the fees paid in the 12 weeks before the
        claim.
      </p>

      <h2>6. Contact</h2>
      <p>Questions about these terms: legal@movequote.example.</p>
    </>
  );
}
