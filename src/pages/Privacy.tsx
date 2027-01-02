import React from "react";
import { StaticPageLayout } from "@/components/layout/StaticPageLayout";
import { ImportantNotice } from "@/components/ui/ImportantNotice";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useTranslation } from "@/hooks/useTranslation";

/** Renders the introduction section of the privacy policy. */
const SectionIntroduction: React.FC = () => (
  <section>
    <h2>1. Introduction</h2>
    <p>
      GiveProtocol (&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;) is
      committed to protecting your privacy. This Privacy Policy explains how we
      collect, use, disclose, and safeguard your information when you use our
      blockchain-based philanthropic platform and related services
      (collectively, the &quot;Service&quot;).
    </p>
    <p>
      We value your privacy and recognize the sensitivity of personal data.
      While blockchain technology enables transparency in donations and
      volunteer contributions, we&apos;ve designed our platform to balance
      transparency with appropriate privacy protections.
    </p>

    <ImportantNotice variant="warning">
      <p className="font-bold">
        IF YOU DO NOT AGREE WITH ANY PART OF THIS PRIVACY POLICY OR OUR TERMS OF
        USE, THEN PLEASE DO NOT USE ANY OF THE SERVICES.
      </p>
    </ImportantNotice>

    <p>
      This Privacy Policy describes the personal data we process, the purposes
      and legal bases for that processing, and the rights available to you under
      applicable data protection law. The legal basis for each processing
      activity is set out in Section 4 (Legal Basis for Processing) and in the
      relevant sections below. We do not treat your provision of personal data
      as blanket consent to all processing; each processing activity relies on
      the specific legal basis identified for it.
    </p>
    <p>
      Where you provide us with personal data relating to another individual
      (such as an organization representative or a volunteer reference), we
      process that data as the data controller on the legal basis identified in
      Section 4. Please ensure you are permitted to share that data with us and,
      where appropriate, make the individual aware of this Privacy Policy.
    </p>
  </section>
);

/** Renders the information collection section of the privacy policy. */
const SectionInformationWeCollect: React.FC = () => (
  <section>
    <h2>2. Information We Collect</h2>

    <h3>2.1 Information You Provide to Us</h3>
    <p>We collect information you provide directly to us when you:</p>
    <ul>
      <li>Create an account or user profile</li>
      <li>Register as a charitable organization</li>
      <li>Register as a volunteer</li>
      <li>Post volunteer opportunities</li>
      <li>Process donations</li>
      <li>Keep private giving records of gifts made outside Give Protocol</li>
      <li>Communicate with us</li>
      <li>Participate in governance activities</li>
    </ul>
    <p>This information may include:</p>
    <ul>
      <li>Identity Data (name, username, title)</li>
      <li>Contact Data (email address, postal address, phone number)</li>
      <li>Account credentials</li>
      <li>Payment information</li>
      <li>Transaction Data (donation history, volunteer hours)</li>
      <li>
        Private giving records you choose to keep (stored encrypted; see Section
        2.5)
      </li>
      <li>Identification documents for identity verification (KYC)</li>
      <li>Organization verification documents</li>
      <li>Professional qualifications and experience</li>
      <li>Volunteer skills and availability</li>
      <li>Feedback and Correspondence Data</li>
      <li>Profile information and preferences</li>
    </ul>

    <h3>2.2 Information Collected Automatically</h3>
    <p>When you use our Service, we automatically collect:</p>
    <ul>
      <li>Technical Data (IP address, browser type, operating system)</li>
      <li>Usage data (pages visited, features used, time spent)</li>
      <li>Device information</li>
      <li>Network information</li>
      <li>
        Blockchain transaction data (wallet addresses, timestamps, donation
        amounts)
      </li>
      <li>Tracking Data from cookies and similar technologies</li>
    </ul>
    <p>
      <strong>IP address.</strong> We collect your IP address automatically when
      you access the Service, when you make a card payment, and when
      administrative or wallet-designation actions are performed on your
      account. We use it to secure the platform, detect and prevent fraud, and
      maintain administrative audit trails. Our legal basis is our legitimate
      interests in keeping the Service and your account secure (Article 6(1)(f)
      GDPR). For card payments, your IP address is shared with our payment
      processor for fraud detection (see Section 5.2 and the
      international-transfer disclosures in Section 9). We retain IP address and
      related security logs for up to twelve (12) months (see Section 7.1).
    </p>

    <h3>2.3 Blockchain Data</h3>
    <p>
      The nature of blockchain technology means that certain transaction
      information is publicly visible on the blockchain, including:
    </p>
    <ul>
      <li>Wallet addresses</li>
      <li>Transaction amounts</li>
      <li>Transaction timestamps</li>
      <li>Smart contract interactions</li>
    </ul>
    <p>
      When you make a donation or receive volunteer verification through Give
      Protocol, your wallet address is recorded both in our internal systems and
      on the public blockchain. While the on-chain record itself does not embed
      your name or email, your wallet address{" "}
      <strong>is linked to your Give Protocol account in our database</strong>{" "}
      for the duration of your account, so within our systems the address is
      personal data relating to you.
    </p>
    <p>
      <strong>
        On-chain records (donation transactions, volunteer verification tokens)
        are permanent and cannot be deleted or modified.
      </strong>{" "}
      When you exercise your right to erasure (see Section 8), we will delete
      all personal data from our internal systems, including the link between
      your account and your wallet address, but the on-chain transaction records
      associated with that wallet address will remain on the public blockchain
      indefinitely. If you have ever publicly connected your wallet address to
      your real-world identity (for example, on social media), that on-chain
      history may remain re-identifiable by third parties beyond our control. We
      recommend reviewing the permanence of blockchain records before connecting
      your wallet.
    </p>
    <p>
      <strong>Legal basis for processing your wallet address.</strong> We
      process your wallet address to deliver the Service you request &mdash;
      recording and verifying your donations and volunteer contributions
      (Article 6(1)(b) GDPR, performance of a contract) &mdash; and to protect
      the integrity and security of on-chain transactions (Article 6(1)(f) GDPR,
      legitimate interests). Your wallet address is a public blockchain
      identifier: while we store it as personal data linked to your account, the
      address itself is visible to anyone on the public blockchain. We retain
      the link between your account and your wallet address for the duration of
      your account (see Section 7.1); the on-chain record is permanent as
      described above. You are first shown this notice at the point your wallet
      is connected, where the wallet connection screen links to this Privacy
      Policy.
    </p>

    <h3>2.4 Information We Will Never Collect &amp; Special-Category Data</h3>
    <ImportantNotice variant="warning">
      <p className="font-bold">
        We will never ask you to share your private keys or wallet seed. Never
        trust anyone or any site that asks you to enter your private keys or
        wallet seed.
      </p>
    </ImportantNotice>
    <p>
      Except as described below for the optional Private Giving Records feature,
      we do not collect any special categories of personal data about you (this
      includes details about your race or ethnicity, religious or philosophical
      beliefs, sex life, sexual orientation, political opinions, trade union
      membership, information about your health, and genetic or biometric data).
      Nor do we collect any information about criminal convictions and offenses,
      except where required for charitable organization verification purposes
      and permitted by law.
    </p>
    <p>
      <strong>
        Special-category data in Private Giving Records (explicit consent).
      </strong>{" "}
      If you choose to use the Private Giving Records feature (Section 2.5) to
      record donations made outside Give Protocol, the charities you support or
      the notes you enter may reveal special categories of personal data (such
      as religious or philosophical beliefs, political opinions, or
      health-related causes). Those records are encrypted in your browser before
      they are stored on our servers &mdash;{" "}
      <strong>we cannot read the records we store</strong> &mdash; and we
      process them solely on the basis of your <strong>explicit consent</strong>{" "}
      (Article 6(1)(a) and Article 9(2)(a) GDPR), which you provide by ticking
      an affirmative consent checkbox on the first-use screen before creating
      your encrypted vault. You may withdraw that consent at any time by using{" "}
      <strong>Delete all private records</strong> on the Private Giving Records
      page (see Sections 4 and 8.2).
    </p>

    <h3>2.5 Private Giving Records</h3>
    <p>
      Give Protocol offers an optional Private Giving Records tool that allows
      donors to keep their own private record of charitable gifts made{" "}
      <strong>outside</strong> Give Protocol. Give Protocol Foundation does not
      use, verify, or vouch for these records; they never feed attestations,
      soulbound tokens (SBTs), reputation scores, public totals, administrative
      views, or Give Protocol tax receipts.
    </p>
    <p>
      <strong>Data stored on our servers (Supabase, eu-west-1).</strong> Your
      records are encrypted in your browser before transmission, and your
      private key is wrapped with your recovery code before storage.{" "}
      <strong>We cannot read the records we store.</strong> Specifically:
    </p>
    <ul>
      <li>
        <strong>Metadata readable by Give Protocol:</strong> that your account
        uses the Private Giving Records feature, your account identifier, your
        public key, schema and key version numbers, your consent version and
        timestamp, your language preference for backup reminder emails, the
        number of records stored, each record&apos;s identifier, created and
        updated timestamps, the approximate size of each encrypted record
        (padded to 512-byte blocks), the timestamps of your last backup and last
        backup reminder email, and &mdash; if you turn on email forwarding
        &mdash; your rotatable private forwarding alias (
        <code>&lt;alias&gt;@in.giveprotocol.net</code>), its enabled and
        daily-limit settings, and for any unopened email waiting in your
        temporary inbox, its identifier, raw size in bytes, received timestamp,
        and 90-day expiration timestamp (never sender, subject, or message
        content).
      </li>
      <li>
        <strong>Encrypted data Give Protocol cannot read:</strong> every field
        of each gift record (charity name, country, tax ID number, amounts,
        currency, date, goods or services received, recurring status, platform,
        reference number, published charity registry lookup result, and notes),
        any unopened raw emails waiting in your temporary receipt inbox
        (encrypted to your vault&apos;s public key before storage), your wrapped
        private key, and your recovery code (which is never sent to our
        servers).
      </li>
    </ul>
    <p>
      <strong>Transient processing of forwarded receipt emails.</strong> If you
      create an optional private forwarding address (
      <code>&lt;alias&gt;@in.giveprotocol.net</code>), an email sent to that
      address passes transiently in readable form through Cloudflare Email
      Routing and our Cloudflare Email Worker&apos;s memory just long enough to
      look up your alias, encrypt the raw message to your vault&apos;s public
      key, and write the ciphertext to your temporary inbox (see Section 5.2).
      Cloudflare Email Routing stores no email content, our Worker does not
      parse the email body and logs nothing from the message, and the encrypted
      inbox item is deleted as soon as you confirm or dismiss it in your browser
      (or automatically after 90 days if left unopened).
    </p>
    <p>
      <strong>
        Optional redacted receipt helper (TypeSafe / Jev, when enabled).
      </strong>{" "}
      Receipt reading always runs locally in your browser first, and the Private
      Giving Records tool works completely without sending receipt text
      anywhere. Where our optional receipt-reading helper is enabled (kept
      turned off by default until our Data Processing Addendum, written
      input-retention confirmation, and regional processing terms with TypeSafe
      are verified) and you affirmatively choose to use it on a receipt, your
      browser first redacts personal identifiers it detects &mdash; donor names,
      email addresses, street addresses and postal codes, phone numbers, payment
      card digits, links, and donor or receipt reference numbers &mdash; and
      shows you the exact redacted text (which you may edit further) before
      anything leaves your device. Only after you tick a separate affirmative
      consent checkbox and click to send does our signed-in zero-log relay
      transmit that approved redacted text (with no user identifier, IP address,
      or account metadata) to TypeSafe (pinned model <code>jev-1.16.0</code>)
      solely to suggest values for blank form fields, which remain unconfirmed
      drafts until you review and save the record.
    </p>
    <p>
      <strong>
        Data processed only in your browser (never sent to Give Protocol):
      </strong>
    </p>
    <ul>
      <li>
        Uploaded receipt files (PDF, <code>.eml</code>, text/HTML, and photos),
        which are read locally on your device and are never uploaded to or
        retained by Give Protocol
      </li>
      <li>
        Text extracted from receipts and suggested field values generated in
        your browser
      </li>
      <li>
        Your unlocked private key, held in your browser&apos;s IndexedDB as a
        non-extractable key and cleared when you sign out
      </li>
      <li>
        Backup files you export from the page &mdash; JSON (which is{" "}
        <strong>not encrypted</strong> and readable by anyone who has the file),
        CSV, and print/PDF copies
      </li>
      <li>
        Giving totals, search queries, duplicate checks, and your local
        preferences to hide or re-show the page&apos;s disclaimer banner,
        dismiss the backup reminder banner for the current cycle, and remember
        the last country selected for new entries (saved in browser{" "}
        <code>localStorage</code>)
      </li>
    </ul>

    <h3>2.6 Aggregated and Anonymized Data</h3>
    <p>
      We may create aggregated and anonymized data (such as statistical or
      demographic data) which will not directly or indirectly reveal your
      identity. For example, we may aggregate donation data to calculate the
      percentage of users supporting specific causes. If we combine aggregated
      data with your personal data so that it can identify you, we treat the
      combined data as personal data subject to this Privacy Policy.
    </p>

    <h3>2.7 Consequences if We Cannot Collect Your Personal Data</h3>
    <p>
      Where we need to collect personal data by law, or under the terms of a
      contract we have with you, and you fail to provide that data when
      requested, we may not be able to perform the contract we have or are
      trying to enter into with you (for example, to provide you with Services).
      In this case, we may have to cancel a service you have with us, but we
      will notify you if this is the case at the time.
    </p>
  </section>
);

/** Renders the information usage section of the privacy policy. */
const SectionHowWeUseInfo: React.FC = () => (
  <section>
    <h2>3. How We Use Your Information</h2>
    <p>We use the information we collect to:</p>
    <ul>
      <li>Provide, maintain, and improve our Services</li>
      <li>Process transactions and send confirmations</li>
      <li>
        Provide the Private Giving Records tool (storing your encrypted records,
        receiving and encrypting emails forwarded to your optional private
        receipt address, performing anonymous published charity registry lookups
        at your request, relaying browser-redacted receipt text to suggest draft
        fields only when enabled and separately approved by you per receipt, and
        sending backup reminder emails)
      </li>
      <li>Verify charitable organizations and volunteers</li>
      <li>Communicate with you about the Service</li>
      <li>Ensure platform security and prevent fraud</li>
      <li>Comply with legal obligations</li>
      <li>Match volunteers with opportunities</li>
      <li>Generate platform analytics and insights</li>
      <li>Facilitate governance participation</li>
    </ul>
  </section>
);

/** Renders the legal basis for processing section of the privacy policy. */
const SectionLegalBasis: React.FC = () => (
  <section>
    <h2>4. Legal Basis for Processing</h2>
    <p>We process your personal data based on:</p>
    <ul>
      <li>
        Performance of a contract when we provide you with our Service (Article
        6(1)(b) GDPR)
      </li>
      <li>
        Legitimate interests in operating, securing, and improving our Service
        (Article 6(1)(f) GDPR)
      </li>
      <li>Compliance with our legal obligations (Article 6(1)(c) GDPR)</li>
      <li>
        Your consent, where applicable (Article 6(1)(a) GDPR), including your{" "}
        <strong>explicit consent</strong> (Article 6(1)(a) and Article 9(2)(a)
        GDPR) for the optional Private Giving Records feature
      </li>
    </ul>
    <p>
      <strong>Explicit consent for Private Giving Records.</strong> Because
      records of outside charitable donations may reveal special-category data
      (such as religious, political, or health-related affiliations), we rely on
      your explicit consent (Article 6(1)(a) and Article 9(2)(a) GDPR) to store
      your encrypted private giving records and vault metadata, to operate your
      optional private receipt-forwarding alias and temporary encrypted inbox if
      you enable email forwarding, and to send backup reminder emails. Before
      you can use the feature, a first-use screen explains browser-side
      encryption, local receipt processing, potential sensitive information,
      recovery-code responsibility, non-use by Give Protocol, registry lookups,
      and deletion; you must tick an affirmative checkbox to proceed, and we
      record the consent version and timestamp. You may turn off email
      forwarding alone at any time (deleting your forwarding alias and unopened
      inbox emails while keeping your saved records), or withdraw consent for
      the entire feature by selecting{" "}
      <strong>Delete all private records</strong> on the page, which immediately
      deletes all stored private giving records, your forwarding alias, any
      unopened inbox emails, and your wrapped key without affecting the
      lawfulness of prior processing (Article 7(3) GDPR).
    </p>
    <p>
      <strong>
        Separate explicit consent for the optional redacted receipt helper.
      </strong>{" "}
      Consenting to Private Giving Records never authorizes automatic external
      processing of uploaded receipt files or opened inbox emails. Where the
      optional TypeSafe / Jev receipt helper is enabled, sending
      browser-redacted receipt text requires a{" "}
      <strong>separate affirmative opt-in consent</strong> (Article 6(1)(a) and
      Article 9(2)(a) GDPR) given only after you inspect the exact redacted text
      in your browser, because organization names left in a redacted receipt may
      still reflect special-category beliefs or affiliations and the redacted
      text may be processed outside the EEA and United Kingdom (see Section
      9.2). If you do not opt in, local on-device receipt reading and manual
      entry remain available in full.
    </p>
    <p>
      You have the right to lodge a complaint with a supervisory authority if
      you believe our processing of your personal data violates applicable law.
      Because Give Protocol Foundation is established in the United States and
      has no establishment in the European Union, no single &ldquo;lead&rdquo;
      supervisory authority applies to us. If you are located in the European
      Union or European Economic Area, you may lodge a complaint with the
      supervisory authority of your habitual residence, place of work, or the
      place of the alleged infringement. A list of EU/EEA supervisory
      authorities is maintained by the{" "}
      <a
        href="https://www.edpb.europa.eu/about-edpb/about-edpb/members_en"
        target="_blank"
        rel="noopener noreferrer"
      >
        European Data Protection Board
      </a>
      {"; the Irish Data Protection Commission ("}
      <a
        href="https://www.dataprotection.ie"
        target="_blank"
        rel="noopener noreferrer"
      >
        www.dataprotection.ie
      </a>
      {") is one such authority. "}
      If you are located in the United Kingdom, you may contact the{" "}
      <strong>Information Commissioner&apos;s Office (ICO)</strong> &mdash;{" "}
      <a href="https://ico.org.uk" target="_blank" rel="noopener noreferrer">
        ico.org.uk
      </a>
      {"."}
    </p>
  </section>
);

/**
 * Section 5.2 entries for the letter and text message providers.
 *
 * @returns The two paragraphs.
 */
const CharityNoticeProviders: React.FC = () => {
  const { t } = useTranslation();
  return (
    <>
      <p>
        <strong>
          {t("privacy.letters.title", "Security letters to charities (Lob).")}
        </strong>{" "}
        {t(
          "privacy.letters.body",
          "When a charity's payout wallet or bank account already on file is replaced, we may mail a letter about the change to the address in the charity's IRS filing. The letter is printed and mailed by Lob.com, Inc. (United States), which receives the charity's name and mailing address and the contents of the letter, including the details of the change.",
        )}
      </p>
      <p>
        <strong>
          {t(
            "privacy.texts.title",
            "Security text messages to charity contacts (Twilio).",
          )}
        </strong>{" "}
        {t(
          "privacy.texts.body",
          "If a charity's authorized representative or second contact gives a phone number and agrees to security texts, we may send messages about changes to payout details or security contacts through Twilio Inc. (United States), which receives the phone number and the message.",
        )}{" "}
        {t(
          "privacy.texts.noMarketing",
          "We do not sell or share mobile numbers or text message consent with third parties or affiliates for marketing.",
        )}
      </p>
    </>
  );
};

/** Renders the information sharing section of the privacy policy. */
const SectionHowWeShare: React.FC = () => (
  <section>
    <h2>5. How We Share Your Information</h2>
    <p>We may share your information in the following circumstances:</p>

    <h3>5.1 With Charitable Organizations</h3>
    <p>
      When you make a fiat (card) donation and recommend a charitable
      organization, you can choose to share your{" "}
      <strong>name and email address</strong> with it. The choice is optional
      and off unless you tick the box at checkout. If you share them, they
      appear with your donation in the charity&apos;s administrative portal, and
      the charity may use them to thank you and to contact you about its work,
      including to ask for support. If you do not, the charity sees the amount
      and date of the donation but not who made it. Give Protocol Foundation
      receives the donation and issues your receipt. We do not share your postal
      address or payment-card details with the charity.
    </p>
    <p>
      You can withdraw this choice at any time by writing to
      privacy@giveprotocol.io. We then remove your name and email address from
      the charity&apos;s portal and tell the charity. The charity is responsible
      for the details it has already received.
    </p>
    <p>
      When you make a <strong>cryptocurrency donation</strong>, the transaction
      details (wallet address, amount, and timestamp) are recorded on the public
      blockchain and are inherently visible to the recipient charity and anyone
      else; we do not additionally share your name or contact details. See
      Section 5.4 (Blockchain Transparency).
    </p>
    <p>
      When you <strong>volunteer</strong> for an organization, we share the
      information necessary to facilitate the volunteer opportunity (such as
      your name and the details you submit in your application) with that
      organization.
    </p>
    <p>
      The legal basis for sharing a card donor&apos;s name and email address is
      your consent (Article 6(1)(a)). For the other sharing described here it is{" "}
      <strong>Article 6(1)(b) (performance of a contract)</strong>, as the
      donation or volunteer engagement is a transaction between you and the
      recipient organization.
    </p>
    <p>
      We never share your <strong>Private Giving Records</strong> with
      charitable organizations.
    </p>

    <h3>5.2 With Service Providers</h3>
    <p>
      We may share information with third-party service providers who help us
      operate our platform, under written data processing agreements that bind
      them to act only on our instructions (Article 28 GDPR) and to apply
      appropriate technical and organisational security measures.
    </p>
    <p>
      <strong>Payment processing (Helcim).</strong> Card donations are processed
      by Helcim Inc., a payment processor based in Calgary, Canada. You give
      your payment details directly to Helcim; we do not receive or store your
      full card number. To take the payment and to carry out fraud-prevention
      checks, Helcim receives your payment details, the cardholder name and any
      billing details you enter, the payment amount, the name of the recipient
      charity, and technical data such as your IP address and device
      information. Helcim acts as a data processor for this activity under a
      data processing agreement; the related cross-border transfer to Canada and
      the safeguards that apply to it are described in Section 9.2.
    </p>
    <p>
      <strong>Transactional email delivery (Resend).</strong> Outbound platform
      emails &mdash; including donation receipts, charity claim and
      volunteer-hours notifications, wallet-designation confirmations, and
      Private Giving Records backup reminder emails &mdash; are delivered
      through Resend, Inc. (United States). Resend receives the recipient&apos;s
      email address and name and any personal data contained in the message
      body, solely to deliver the email on our behalf. For Private Giving
      Records backup reminders (sent approximately three days after your first
      records are added if you have not yet created a backup, and each January
      if you have not backed up since the start of the year; wallet-only
      accounts receive no email), Resend receives only your email address and a
      fixed reminder message in your chosen language &mdash;{" "}
      <strong>never any record content</strong>. This processing is governed by
      a Data Processing Agreement with Resend; the international-transfer
      mechanism is set out in Section 9.2.
    </p>
    <CharityNoticeProviders />
    <p>
      <strong>
        Inbound receipt email routing for Private Giving Records (Cloudflare).
      </strong>{" "}
      If you enable a private receipt-forwarding address (
      <code>&lt;alias&gt;@in.giveprotocol.net</code>) on the Private Giving
      Records page, emails sent to that address are received by Cloudflare, Inc.
      via Cloudflare Email Routing and handed in memory to our Cloudflare Email
      Worker. Cloudflare states that Email Routing stores no email content. Our
      Worker performs four steps only: it looks up the alias, fetches your
      vault&apos;s public key, encrypts the raw email in memory to your public
      key using HPKE, and stores the ciphertext in our private EU-hosted
      storage. The Worker does not parse the email body and logs nothing from
      the message; unknown and disabled aliases are rejected identically, as are
      messages over 10 MB or over your daily or account inbox limit. This
      processing is governed by Cloudflare&apos;s Data Processing Addendum (see
      Section 9.2).
    </p>
    <p>
      <strong>
        Published charity registry lookups for Private Giving Records
        (Supabase).
      </strong>{" "}
      When you click a published charity list lookup button on the Private
      Giving Records page (for example, IRS for the United States, CRA for
      Canada, the Charity Commission for England and Wales, or SAT for Mexico),
      your browser sends only the country code and the tax ID number or charity
      name being looked up in the request body using our public API key, with{" "}
      <strong>no sign-in token or cookies</strong>. As with any web request,
      Supabase still sees your IP address and browser details. This processing
      is governed by our Data Processing Agreement with Supabase (see Section
      9.2).
    </p>
    <p>
      <strong>
        Optional redacted receipt helper for Private Giving Records (TypeSafe,
        when enabled).
      </strong>{" "}
      Where the optional receipt helper is enabled and you inspect a
      browser-redacted receipt, tick the separate consent checkbox, and approve
      sending it, our Supabase Edge Function relay (
      <code>private-giving-jev</code>) forwards only the approved redacted
      receipt text and fixed field-selection questions to TypeSafe AI (
      <code>api.typesafe.ai</code>, pinned model <code>jev-1.16.0</code>). Our
      relay verifies your sign-in and applies an ephemeral in-memory rate limit,
      stores and logs nothing (no request or response bodies and no user
      metadata), and sends TypeSafe{" "}
      <strong>
        no user identifier, IP address, cookies, or account metadata
      </strong>
      . TypeSafe states that API inputs and outputs are not used to train or
      modify model weights without explicit consent. This feature flag remains
      turned off by default until our Data Processing Addendum with TypeSafe is
      signed, written confirmation of API input retention is verified, and
      regional processing commitments are live (see Sections 7.1 and 9.2).
    </p>
    <p>
      Other named processors &mdash; including our error-monitoring provider
      (Sentry) and, where active, analytics (Google Analytics 4) &mdash; are
      described, together with the international-transfer safeguards that apply
      to them, in Sections 9.2 and 11.2.
    </p>

    <h3>5.3 For Legal Compliance</h3>
    <p>
      We may disclose information when required by law or to protect our rights
      and safety.
    </p>

    <h3>5.4 Blockchain Transparency</h3>
    <p>
      Transaction data is publicly visible on the blockchain as part of its
      transparent nature.
    </p>

    <h3>5.5 Data Storage Location</h3>
    <p>
      Personal data submitted through Give Protocol &mdash; including encrypted
      Private Giving Records and their vault metadata &mdash; is stored on
      servers located in <strong>Ireland, European Union</strong> (Supabase
      eu-west-1 region). Encrypted disaster-recovery backups are held in the
      same region. Because Private Giving Records are encrypted in your browser
      before upload, we cannot read the records we store. Further detail on
      cross-border data flows, including residual transfers to third-party
      processors and remote access by our staff, is set out in Section 9
      (International Data Transfers).
    </p>
  </section>
);

/** Renders the data security section of the privacy policy. */
const SectionDataSecurity: React.FC = () => (
  <section>
    <h2>6. Data Security</h2>
    <p>
      We implement appropriate technical and organizational measures to protect
      your personal data against unauthorized access, alteration, disclosure, or
      destruction. However, no method of transmission over the internet or
      electronic storage is 100% secure.
    </p>
    <p>
      <strong>Browser-side encryption for Private Giving Records.</strong>{" "}
      Private Giving Records are encrypted in your browser before they are sent
      to our servers, so <strong>we cannot read the records we store</strong>.
      Specifically, we apply the following technical safeguards:
    </p>
    <ul>
      <li>
        Record payloads are encrypted in the browser using Hybrid Public Key
        Encryption (HPKE, RFC 9180: DHKEM P-256, HKDF-SHA256, and AES-256-GCM).
      </li>
      <li>
        Your vault&apos;s private key is wrapped using PBKDF2-SHA256 (600,000
        iterations) and AES-256-GCM derived from a 160-bit recovery code that is
        never transmitted to Give Protocol.
      </li>
      <li>
        Each encrypted record is cryptographically bound to its account, record
        identifier, and key version so it cannot be moved to another row, and
        stored ciphertext is padded to 512-byte blocks.
      </li>
      <li>
        Raw emails sent to your optional private forwarding address (
        <code>&lt;alias&gt;@in.giveprotocol.net</code>) are encrypted in Worker
        memory to your vault&apos;s public key using the same HPKE suite (RFC
        9180: DHKEM P-256, HKDF-SHA256, and AES-256-GCM) and cryptographically
        bound to your account, message identifier, and key version before being
        written to private storage.
      </li>
      <li>
        Database row-level security restricts donors to their own rows and
        requires records to match the account&apos;s current key version.
      </li>
    </ul>
    <p>
      Any backup files you choose to download from the Private Giving Records
      page (JSON, CSV, or print/PDF) are stored on your device and are under
      your sole control. Note that exported JSON backup files are{" "}
      <strong>not encrypted</strong> and can be read by anyone who has access to
      the file.
    </p>
    <p>
      As a technical measure under GDPR Article 32, we log and monitor
      administrative access to personal data &mdash; including the action taken
      and when it occurred &mdash; to detect unauthorized access, demonstrate
      accountability, and reconstruct events in the unlikely event of a personal
      data breach (Article 34). Donor personal data is not duplicated into these
      administrative-access logs. Administrative-access logs are distinct from
      the authentication and security logs described in &sect;7.1; their
      retention period is governed by our internal Record of Processing
      Activities.
    </p>
  </section>
);

/** Renders the data retention section of the privacy policy. */
const SectionDataRetention: React.FC = () => (
  <section>
    <h2>7. Data Retention</h2>
    <p>
      We retain personal data only for as long as necessary to fulfill the
      purposes outlined in this Privacy Policy, unless a longer retention period
      is required or permitted by law. Specific retention periods per data
      category are set out below.
    </p>

    <h3>7.1 Retention Periods by Data Category</h3>
    <ul>
      <li>
        <strong>Donation and transaction records</strong> (donation amounts,
        charity recipient, transaction timestamps, tax-relevant attribution):
        retained for <strong>seven (7) years</strong> after the donation, to
        satisfy charitable tax-reporting and audit obligations under US and EU
        member-state law. After this period, records are aggregated and the
        personal identifiers are removed.
      </li>
      <li>
        <strong>Private giving records and vault metadata</strong> (encrypted
        outside-giving records, wrapped private key, consent version and
        timestamp, and backup-reminder metadata): retained until you delete
        individual records, select <strong>Delete all private records</strong>{" "}
        on the page, or delete your account. These records are{" "}
        <strong>never deleted automatically on a timer</strong>. Vault and
        reminder metadata are kept for as long as the vault and records exist.
        When you delete your account, all private giving records and the vault
        are deleted with the account. Disaster-recovery backups (Section 7.2)
        contain only ciphertext. Any backup files you download (JSON, CSV,
        print/PDF) remain under your control on your own device.
      </li>
      <li>
        <strong>
          Private receipt-forwarding alias and temporary encrypted inbox
        </strong>{" "}
        (optional rotatable <code>@in.giveprotocol.net</code> alias and
        HPKE-encrypted raw forwarded emails): your forwarding alias is retained
        until you rotate it, turn off email import, select{" "}
        <strong>Delete all private records</strong>, or delete your account.
        Encrypted raw emails waiting in your temporary inbox are deleted as soon
        as you confirm and save a gift from the email or dismiss it on the page,
        when you turn off email import, when you reset your vault or select{" "}
        <strong>Delete all private records</strong>, when you delete your
        account, or automatically after <strong>ninety (90) days</strong> if
        left unopened.
      </li>
      <li>
        <strong>
          Optional redacted receipt helper requests (TypeSafe / Jev, when
          enabled)
        </strong>
        : Give Protocol&apos;s relay Edge Function stores and logs{" "}
        <strong>nothing</strong> &mdash; zero retention of redacted receipt
        text, questions, or suggested field answers in our databases or logs,
        with ephemeral hashed rate-limit counters held only in process memory
        for up to ten (10) minutes. TypeSafe processes the redacted payload
        under our processor terms once enabled (see Sections 5.2 and 9.2).
      </li>
      <li>
        <strong>Identity verification documents</strong> (identity-verification
        KYC documents, charity registration documents): the Foundation performs
        KYC for <strong>identity verification only</strong> &mdash; to bind a
        charity, recipient, or wallet to a verified identity for grant integrity
        and fraud deterrence. The Foundation is{" "}
        <strong>not an anti-money-laundering (AML) obliged entity</strong> (it
        is not a money services business, money transmitter, or virtual-asset
        service provider), so this KYC is <strong>not</strong> AML customer due
        diligence and the five-year AML record-keeping regime does not apply.
        Verification documents are retained only for the duration of the
        verified relationship and deleted when that relationship ends. Where a
        verification is <strong>rejected</strong>, the application and its
        documents are deleted within <strong>thirty (30) days</strong> of the
        final decision. This 30-day period is grounded in{" "}
        <strong>GDPR data minimisation and storage limitation</strong> (Article
        5(1)(c) and Article 5(1)(e)), not on AML record-keeping; we retain a
        rejected application beyond 30 days only where strictly necessary for an
        active regulatory or legal dispute. This identity-only, non-AML posture
        applies while the Foundation does not take custody of donor or recipient
        funds, does not accept regulated money flows, and keeps payment
        processing intermediated by our regulated payment processor (Helcim) and
        on-chain transfers wallet-to-recipient; if any of those facts change,
        this retention basis will be re-assessed.
      </li>
      <li>
        <strong>Account profile data</strong> (name, email, contact details,
        profile preferences, volunteer skills): retained for as long as the
        account is active. On account deletion, profile data is anonymized or
        deleted within <strong>thirty (30) days</strong> of the deletion request
        being processed.
      </li>
      <li>
        <strong>Volunteer activity records</strong> (volunteer hours, charity
        affiliations, references): retained for the duration of the account plus{" "}
        <strong>three (3) years</strong> to allow verification of past volunteer
        history by current and prospective charities, and to defend against
        disputes. After this period, records are anonymized.
      </li>
      <li>
        <strong>Authentication and security logs</strong> (login events, session
        metadata, IP addresses, security audit trails): retained for up to{" "}
        <strong>twelve (12) months</strong> for security monitoring, fraud
        detection, and incident investigation. Logs relating to an active or
        recent security incident may be retained longer until the incident is
        closed.
      </li>
      <li>
        <strong>Communications and correspondence</strong> (support tickets,
        emails, in-app messages): retained for up to{" "}
        <strong>three (3) years</strong> from the last interaction, for quality
        assurance and dispute resolution.
      </li>
      <li>
        <strong>Cookie and analytics data</strong>: retained per the cookie
        lifetime declared in our Cookies notice; aggregated analytics are
        retained indefinitely in non-personal form.
      </li>
      <li>
        <strong>Blockchain transaction data</strong>: by the immutable nature of
        public blockchains, on-chain transactions cannot be deleted. Where
        on-chain data is linked to a Give Protocol account, we can sever the
        link in our off-chain records but cannot remove the underlying on-chain
        record.
      </li>
    </ul>

    <h3>7.2 Backup Retention and the Right to Erasure</h3>
    <p>
      When you exercise the right to erasure (Article 17 GDPR), we delete your
      personal data from our live production systems promptly. Because we
      operate encrypted database backups for disaster-recovery purposes,
      residual copies of your data may persist in those backups for up to{" "}
      <strong>seven (7) days</strong> after your erasure request is processed in
      production. We do not access, sell, share, or otherwise use backup data
      for any purpose other than restoring service in the event of a disaster.
      Backup data is encrypted at rest and is rotated out automatically as the
      backup retention window passes.
    </p>
    <p>
      If a disaster-recovery restore takes place during the backup retention
      window, any restored copies of previously-erased data are re-deleted
      within twenty-four (24) hours of the restore completing, and a record of
      the re-deletion is logged.
    </p>

    <h3>7.3 Legal and Regulatory Retention</h3>
    <p>
      We may retain specific records beyond the periods stated above where
      required by law (for example, where a tax authority, supervisory
      authority, or court order requires longer retention), or where the records
      are necessary for the establishment, exercise, or defense of legal claims.
      In those cases, retention is limited to what is strictly necessary for the
      legal purpose and the data is segregated from active processing.
    </p>

    <h3>7.4 Personal Data Breach Notification</h3>
    <p>
      If we determine that a personal data breach has occurred that is likely to
      result in a risk to your rights and freedoms, we will notify the competent
      supervisory authority within seventy-two (72) hours of becoming aware of
      the breach, in line with Article 33 GDPR. If the breach is likely to
      result in a high risk to your rights and freedoms, we will also notify you
      directly without undue delay, in line with Article 34 GDPR. We maintain an
      internal register of all personal data breaches as required by Article
      33(5) GDPR.
    </p>
  </section>
);

/** Renders the user rights section of the privacy policy. */
const SectionYourRights: React.FC = () => (
  <section>
    <h2>8. Your Rights</h2>
    <p>
      Depending on your location, you may have certain rights regarding your
      personal data, including:
    </p>
    <ul>
      <li>Right to access your personal data</li>
      <li>Right to correct inaccurate data</li>
      <li>Right to delete your data</li>
      <li>Right to restrict processing</li>
      <li>Right to data portability</li>
      <li>Right to object to processing</li>
      <li>Right to withdraw consent</li>
    </ul>
    <p>
      To exercise these rights, please contact us at privacy@giveprotocol.io. If
      you are located in the European Union, the European Economic Area, or the
      United Kingdom, you may also exercise your rights or raise a concern
      through our appointed Article 27 representative, <strong>DataRep</strong>{" "}
      (see Section 13 for postal contact details), in addition to your right to
      lodge a complaint with a supervisory authority.
    </p>

    <h3>8.1 Right to Erasure &mdash; Blockchain Limitation</h3>
    <p>
      Exercising your right to erasure (Article 17 GDPR) will result in deletion
      of all personal data from our internal systems within{" "}
      <strong>30 days</strong>, including the link between your Give Protocol
      account and your wallet address. However, transaction data that has
      already been recorded on public blockchain networks (such as Arbitrum,
      Base, and Optimism) <strong>cannot be erased</strong>, because blockchain
      ledgers are immutable by design and no technical means exist to remove or
      alter a confirmed on-chain record.
    </p>
    <p>
      This means that after your erasure request is fulfilled, donation
      transactions and volunteer-verification tokens linked to your wallet
      address remain publicly visible on-chain. If you have previously linked
      your identity to your wallet address through public means outside of our
      platform, we cannot control the re-identification of your on-chain
      history. This limitation is described further in Section 2.3, and the
      corresponding retention position is set out in Section 7.1.
    </p>

    <h3>8.2 Private Giving Records &mdash; Rights and Recovery Limitation</h3>
    <ul>
      <li>
        <strong>Access and data portability:</strong> Because we cannot read
        stored Private Giving Records or unopened inbox emails, our
        account-level <strong>Download my data</strong> export includes a{" "}
        <code>private_giving_records</code> section containing metadata only
        (vault, record, forwarding-alias, and unopened-inbox metadata), together
        with a note directing you to <strong>Download backup</strong> on the
        Private Giving Records page to export the readable contents in your
        browser (JSON, CSV, or print/PDF).
      </li>
      <li>
        <strong>Correction:</strong> You can edit any field of your private
        giving records directly on the Private Giving Records page.
      </li>
      <li>
        <strong>Erasure and withdrawal of consent:</strong> You can delete
        records individually on the page, turn off email import to delete your
        forwarding alias and any unopened inbox emails while keeping saved
        records, delete all records, your alias, any unopened inbox emails, and
        your wrapped key at once using{" "}
        <strong>Delete all private records</strong> (which withdraws your
        consent), or delete your Give Protocol account (which deletes all
        private giving records, unopened inbox storage files, your alias, and
        the vault).
      </li>
      <li>
        <strong>Recovery limitation:</strong> Because your records are encrypted
        in your browser and we never receive your recovery code,{" "}
        <strong>
          if you lose both your recovery code and all devices where your vault
          is unlocked, Give Protocol cannot recover your records
        </strong>
        . Only a backup file you previously downloaded can restore them, and any
        records added after that backup are permanently lost.
      </li>
    </ul>
  </section>
);

/**
 * Section 9.2 entries for the letter and text message providers.
 *
 * @returns The two list items.
 */
const CharityNoticeTransfers: React.FC = () => {
  const { t } = useTranslation();
  return (
    <>
      <li>
        <strong>
          {t("privacy.transfers.letters.title", "Security letters (Lob)")}
        </strong>
        :{" "}
        {t(
          "privacy.transfers.letters.body",
          "the data listed in Section 5.2 is processed by Lob.com, Inc. in the United States. Where EU or UK data protection law applies, the transfer is covered by the European Commission's Standard Contractual Clauses under Lob's Data Processing Agreement (Art. 46(2)(c) GDPR).",
        )}
      </li>
      <li>
        <strong>
          {t(
            "privacy.transfers.texts.title",
            "Security text messages (Twilio)",
          )}
        </strong>
        :{" "}
        {t(
          "privacy.transfers.texts.body",
          "the data listed in Section 5.2 is processed by Twilio Inc. in the United States. Where EU or UK data protection law applies, the transfer is covered by the EU-US Data Privacy Framework (including its UK Extension) or by the Standard Contractual Clauses in Twilio's Data Protection Addendum (Art. 45 and Art. 46(2)(c) GDPR).",
        )}
      </li>
    </>
  );
};

/** Renders the international data transfers section of the privacy policy. */
const SectionInternationalTransfers: React.FC = () => (
  <section>
    <h2>9. International Data Transfers</h2>

    <h3>9.1 Primary Database &mdash; European Economic Area</h3>
    <p>
      Personal data stored in our primary database remains within the European
      Economic Area (Ireland). We do not transfer primary database data to
      countries outside the EEA for storage purposes. For EU and UK data
      subjects whose personal data is held only in the primary database, no
      Article 44&ndash;49 GDPR transfer occurs by virtue of storage.
    </p>

    <h3>9.2 Residual Transfers &mdash; Third-Party Processors</h3>
    <p>
      Certain processing activities still involve personal data being
      transmitted outside the EEA. For each active processor transfer, we rely
      on a recognised Article 46 GDPR transfer mechanism (typically the European
      Commission&apos;s Standard Contractual Clauses (&quot;SCCs&quot;)) or,
      where applicable, an adequacy decision.
    </p>
    <ul>
      <li>
        <strong>Platform hosting, lookups, and support (Supabase)</strong>: our
        primary database, authentication, and storage are operated on
        Supabase&apos;s managed infrastructure within the EEA (Ireland,
        eu-west-1). This also handles anonymous published charity registry
        lookups initiated from the Private Giving Records page (sending only the
        country code and tax ID number or charity name with no sign-in token or
        cookies, though Supabase sees your IP address and browser details as
        with any web request). Supabase, Inc. is incorporated in the United
        States, and its personnel may access the EU-hosted data remotely for
        platform administration, support, and incident response. Following EDPB
        guidance, such remote access from a third country is treated as a
        transfer for GDPR purposes even though the data remains stored in the
        EEA. This access-based transfer is covered by the European
        Commission&apos;s Standard Contractual Clauses (Module Two,
        controller-to-processor) incorporated into our Data Processing Agreement
        with Supabase (Art. 46(2)(c) GDPR).
      </li>
      <li>
        <strong>Payment processing (Helcim)</strong>: where you make a card
        donation, the data listed in Section 5.2 is processed by Helcim Inc. in
        Canada to take the payment and to perform fraud-prevention checks.
        Transfers to Canada rely on the European Commission&apos;s adequacy
        decision for Canadian commercial organisations subject to PIPEDA and, as
        a supplementary safeguard, the European Commission&apos;s Standard
        Contractual Clauses under our data processing agreement with Helcim.
        Helcim receives your data only when you continue to payment on our
        payment page.
      </li>
      <li>
        <strong>Error monitoring (Sentry)</strong>: application error and
        performance data is sent to Sentry. Where the Sentry organisation is
        hosted in the United States, this constitutes a transfer to a third
        country and is covered by SCCs. In default always-on error monitoring,
        replay capture and performance tracing are disabled and email
        identifiers are stripped from Sentry user context (optional session
        analytics require your consent; see Section 11.2).{" "}
        <strong>
          Nothing is sent to Sentry from the Private Giving Records page or from
          the Give Dashboard while Private Giving Records is enabled
        </strong>
        : breadcrumbs from those views are dropped, and error text is replaced
        with fixed codes.
      </li>
      <li>
        <strong>Inbound receipt email routing (Cloudflare)</strong>: if you
        create an optional private receipt-forwarding address (
        <code>&lt;alias&gt;@in.giveprotocol.net</code>), emails sent to that
        address are received across the global edge network operated by
        Cloudflare, Inc. (United States) via Cloudflare Email Routing and
        encrypted in memory to your vault&apos;s public key by a Cloudflare
        Email Worker before the ciphertext is written to our EU-hosted Supabase
        storage. Cloudflare states that Email Routing stores no email content,
        and our Worker logs nothing from the message. Where edge routing or
        processing occurs outside the EEA or United Kingdom, the transfer is
        covered by the EU&ndash;US Data Privacy Framework adequacy decision
        (where applicable) and the Standard Contractual Clauses incorporated
        into Cloudflare&apos;s Data Processing Addendum (Art. 45 and Art.
        46(2)(c) GDPR), and applies only if you enable and send mail to your
        private forwarding address.
      </li>
      <li>
        <strong>
          Optional redacted receipt helper for Private Giving Records (TypeSafe,
          when enabled)
        </strong>
        : when enabled and separately approved by you after reviewing the
        browser-redacted receipt text, our zero-log relay sends the redacted
        text (without your user identifier, IP address, or account metadata) to
        TypeSafe AI (<code>api.typesafe.ai</code>, pinned model{" "}
        <code>jev-1.16.0</code>). TypeSafe routes requests across multi-region
        compute infrastructure &mdash; including the European Union, the United
        States, and Asia-Pacific (excluding China) &mdash; by location and
        service load (the only locked single-region endpoint TypeSafe currently
        offers is US-only; no EU-only endpoint is offered today), so approved
        redacted text may leave the EEA and United Kingdom. Transfers are
        governed by the European Commission&apos;s Standard Contractual Clauses
        (Art. 46(2)(c) GDPR) under our Data Processing Addendum with TypeSafe
        together with your separate explicit opt-in consent per redacted
        receipt, and the feature flag remains turned off until the signed Data
        Processing Addendum, written input-retention confirmation, and regional
        processing terms are verified.
      </li>
      <li>
        <strong>Transactional email delivery (Resend)</strong>: recipient email
        addresses, names, and message content are transmitted to Resend, Inc. in
        the United States to deliver platform emails, including Private Giving
        Records backup reminder emails (which transmit only your email address
        and fixed reminder text in your language, with no record content). This
        transfer is covered by the Standard Contractual Clauses incorporated
        into our Data Processing Agreement with Resend (Art. 46(2)(c) GDPR), and
        applies only to users who receive a transactional email from us.
      </li>
      <CharityNoticeTransfers />
      <li>
        <strong>Analytics (Google Analytics 4, if active)</strong>: where we
        operate analytics that transmit usage data to Google in the United
        States, the transfer is covered by the EU&ndash;US Data Privacy
        Framework adequacy decision and Google&apos;s SCCs. We only load
        analytics after you grant cookie consent (see our Cookies notice), and{" "}
        <strong>
          Google Analytics is never loaded on the Private Giving Records page or
          on the Give Dashboard while Private Giving Records is enabled
        </strong>
        .
      </li>
      <li>
        <strong>Remote database access by US-based staff</strong>: members of
        our engineering and operations team based in the United States may
        access the primary database remotely for administration, support, and
        incident response. Following EDPB guidance, remote access from a third
        country is treated as a transfer for GDPR purposes. Such access is
        governed by intra-group SCCs and role-based access controls, with access
        events logged.
      </li>
      <li>
        <strong>Blockchain layer</strong>: by design, public blockchain networks
        are globally distributed and immutable. On-chain data (wallet addresses,
        transaction amounts, timestamps, smart-contract interactions) is not
        subject to geographic restriction and cannot be subjected to a transfer
        mechanism in the conventional sense. We minimise the personal data
        published on-chain, as described in Section 2.3.
      </li>
    </ul>

    <h3>9.3 Your Rights in Respect of Transfers</h3>
    <p>
      You may request a copy of the safeguards we rely on for any third-country
      transfer by contacting us at privacy@giveprotocol.io.
    </p>
  </section>
);

/** Renders the policy changes section of the privacy policy. */
const SectionChanges: React.FC = () => (
  <section>
    <h2>10. Changes to This Privacy Policy</h2>
    <p>
      We may update this Privacy Policy from time to time. We will notify you of
      any material changes by posting the new Privacy Policy on this page and
      updating the effective date.
    </p>
  </section>
);

/** Renders the cookie preferences and analytics processing section of the privacy policy. */
const SectionCookiePreferences: React.FC = () => (
  <section>
    <h2>11. Cookie Preferences and Analytics Processing</h2>
    <p>
      We use cookies and similar technologies on our platform. Some are
      essential and cannot be disabled; others are optional and require your
      explicit consent.
    </p>

    <h3>11.1 Essential technologies</h3>
    <p>
      Required for the site to function: session authentication, CSRF
      protection, and storing your privacy preferences. On the Private Giving
      Records page, browser storage is also used locally to hold your unlocked
      non-extractable private key in IndexedDB (cleared on sign-out) and to
      remember your local preferences &mdash; whether you have hidden the
      page&apos;s disclaimer banner, dismissed the backup reminder banner for
      the current cycle, and the last country selected for new entries &mdash;
      in <code>localStorage</code>. These are always active and cannot be turned
      off.
    </p>

    <h3>11.2 Error monitoring and session analytics (Sentry)</h3>
    <p>
      <strong>Error monitoring (always active).</strong> We use Sentry
      (Functional Software, Inc., 45 Fremont Street, San Francisco, CA 94105,
      USA) to receive error reports. In this mode, Sentry receives only a
      randomly generated, opaque session identifier &mdash; no email address, no
      account information, and no session recording. We rely on our legitimate
      interests in operating a stable, secure service (Art. 6(1)(f) GDPR). You
      have the right to object to this processing at any time by contacting us
      at the address in &sect;13 (Art. 21 GDPR).
    </p>
    <p>
      <strong>Session analytics (optional &mdash; consent required).</strong>{" "}
      With your consent, we also enable enhanced Sentry analytics. In this mode,
      Sentry additionally receives your user identifier, email address, and
      masked session activity. Session replays are configured with{" "}
      <code>maskAllText: true</code> and <code>blockAllMedia: true</code>{" "}
      &mdash; all text and media visible on screen is masked or blocked before
      transmission to Sentry, so no readable content is captured in replay
      recordings. The legal basis for this processing is your consent (Art.
      6(1)(a) GDPR).
    </p>
    <p>
      <strong>Private Giving Records exclusion.</strong> Nothing is sent to
      Sentry from the Private Giving Records page or from the Give Dashboard
      while Private Giving Records is enabled: breadcrumbs from those views are
      dropped, and error text is replaced with fixed codes. Likewise,{" "}
      <strong>
        Google Analytics is not loaded on the Private Giving Records page or on
        the Give Dashboard while Private Giving Records is enabled
      </strong>
      , regardless of your cookie preferences.
    </p>
    <p>
      Data is transferred to the United States under EU Standard Contractual
      Clauses (Art. 46(2)(c) GDPR) per our Data Processing Agreement with Sentry
      &mdash; see the International Transfers section. You may withdraw consent
      at any time via the <strong>Cookie preferences</strong> link in the site
      footer (Art. 7(3) GDPR). Withdrawal does not affect the lawfulness of
      processing before withdrawal.
    </p>

    <h3>11.3 Your consent choices</h3>
    <p>A consent banner is shown on your first visit. You may:</p>
    <ul>
      <li>
        <strong>Accept all</strong> &mdash; enable session analytics in addition
        to the always-on essential technologies and error monitoring described
        in &sect;11.2
      </li>
      <li>
        <strong>Decline non-essential</strong> &mdash; only essential
        technologies and the always-on error monitoring described in &sect;11.2
        will run; session analytics will not
      </li>
      <li>
        <strong>Customize</strong> &mdash; toggle session analytics on or off;
        essential technologies and error monitoring cannot be turned off
      </li>
    </ul>
    <p>
      You may withdraw or change your consent at any time via the{" "}
      <strong>Cookie preferences</strong> link in the site footer. Withdrawal
      does not affect the lawfulness of processing before withdrawal (Art. 7(3)
      GDPR).
    </p>
  </section>
);

/** Renders the children's privacy section of the privacy policy. */
const SectionChildrensPrivacy: React.FC = () => (
  <section>
    <h2>12. Children&apos;s Privacy</h2>
    <p>
      Our Service is intended for users aged 16 and over. When you register, you
      must affirm via our age-affirmation gate that you meet this requirement.
      We rely on this self-attestation as our age-verification mechanism. This
      processing is carried out for the performance of our contract with you
      under Art. 6(1)(b) GDPR.
    </p>
    <p>
      We do not knowingly collect personal data from individuals under the age
      of 16. If we discover or are notified that we hold personal data belonging
      to a user under 16, we will delete that account and all associated
      personal data immediately and without exception. No parental-consent
      alternative is available; the only outcome is prompt erasure.
    </p>
    <p>
      If you believe an under-16 individual has registered with our Service,
      please contact us at{" "}
      <a href="mailto:privacy@giveprotocol.io">privacy@giveprotocol.io</a> so we
      can take immediate action.
    </p>
  </section>
);

/** Renders the contact information section of the privacy policy. */
const SectionContactUs: React.FC = () => (
  <section className="mt-12 pt-8 border-t border-gray-200 dark:border-gray-700">
    <h2>13. Data Controller and Contact</h2>
    <p>
      The data controller responsible for the personal data described in this
      Privacy Policy is:
    </p>
    <p className="mt-4 p-4 bg-gray-50 dark:bg-gray-800 rounded-lg">
      <strong>Give Protocol Foundation</strong>
      <br />
      1930 18th St NW, Suite B2 PMB2430
      <br />
      Washington, DC 20009
      <br />
      United States
      <br />
      <br />
      <strong>Privacy contact:</strong>{" "}
      <a href="mailto:privacy@giveprotocol.io">privacy@giveprotocol.io</a>
    </p>
    <p>
      Give Protocol Foundation is established in the United States. Where we
      process the personal data of individuals located in the European Union,
      the European Economic Area, or the United Kingdom in connection with
      offering our Service to them, that processing is subject to the EU General
      Data Protection Regulation and the UK GDPR under their extraterritorial
      scope (Art. 3(2) GDPR).
    </p>
    <p>
      Because we have no establishment in the European Union or the United
      Kingdom, we have appointed a representative in each under Article 27 of
      the EU GDPR and the UK GDPR respectively. Our appointed representative is{" "}
      <strong>DataRep</strong> (Data Protection Representative Limited, a
      company incorporated in Ireland under registration number 616588). You may
      contact DataRep on any matter relating to our processing of your personal
      data. When contacting them, please address your correspondence to{" "}
      &ldquo;DataRep&rdquo; and reference &ldquo;Give Protocol Foundation&rdquo;
      so that your request reaches us; correspondence sent to us directly at
      these locations may not be received.
    </p>
    <p className="mt-2 p-4 bg-gray-50 dark:bg-gray-800 rounded-lg">
      <strong>Our appointed representative:</strong>
      <br />
      Data Protection Representative Limited (trading as DataRep), incorporated
      in Ireland with company registration number 616588
      <br />
      Email:{" "}
      <a href="mailto:digitalrequest@datarep.com">digitalrequest@datarep.com</a>
      <br />
      Telephone: +353 (1) 919 8899
      <br />
      <br />
      <strong>Representative in the EU / EEA (Art. 27 EU GDPR):</strong>
      <br />
      DataRep, The Cube, Monahan Road, Cork, T12 H1XY, Republic of Ireland
      <br />
      DataRep also maintains a postal contact address in each EU and EEA member
      state; the full list of national contact locations is available at{" "}
      <a
        href="https://www.datarep.com"
        target="_blank"
        rel="noopener noreferrer"
      >
        www.datarep.com
      </a>
      .
      <br />
      <br />
      <strong>Representative in the United Kingdom (Art. 27 UK GDPR):</strong>
      <br />
      DataRep, 107-111 Fleet Street, London, EC4A 2AB, United Kingdom
    </p>
    <p>
      You may also continue to contact us directly about your personal data at{" "}
      <a href="mailto:privacy@giveprotocol.io">privacy@giveprotocol.io</a>.
    </p>
  </section>
);

/** Privacy policy page displaying GiveProtocol's data handling practices. */
export const Privacy: React.FC = () => {
  usePageTitle("Privacy Policy");
  return (
    <StaticPageLayout
      title="GiveProtocol Privacy Policy"
      effectiveDate="Effective Date: January 2, 2027"
    >
      <SectionIntroduction />
      <SectionInformationWeCollect />
      <SectionHowWeUseInfo />
      <SectionLegalBasis />
      <SectionHowWeShare />
      <SectionDataSecurity />
      <SectionDataRetention />
      <SectionYourRights />
      <SectionInternationalTransfers />
      <SectionChanges />
      <SectionCookiePreferences />
      <SectionChildrensPrivacy />
      <SectionContactUs />
    </StaticPageLayout>
  );
};

export default Privacy;
