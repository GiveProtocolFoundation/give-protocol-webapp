import React, { useCallback, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useTranslation } from "@/hooks/useTranslation";
import {
  openContactChangeLink,
  type ContactChangeOutcome,
} from "@/services/charityContactService";

interface ContactChangeLinkProps {
  /** Which link in the emails leads here. */
  action: "confirm" | "cancel";
}

interface TextConsentFieldProps {
  checked: boolean;
  onChange: (_event: React.ChangeEvent<HTMLInputElement>) => void;
}

/** Optional, unticked agreement to security texts, with the legal pages. */
function TextConsentField({ checked, onChange }: TextConsentFieldProps) {
  const { t } = useTranslation();
  return (
    <div className="mt-4 space-y-1 text-left text-xs text-content-secondary">
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={checked}
          onChange={onChange}
          className="mt-0.5"
        />
        <span>
          {t(
            "charity.contactLink.textConsent",
            "The mobile number shown in my email is my own, and I agree to receive security text messages from Give Protocol at it about changes to payout details and security contacts. Message frequency varies. Message and data rates may apply. Reply STOP to end. For help, email support@giveprotocol.io. Agreeing is optional.",
          )}
        </span>
      </label>
      <p className="flex gap-3 pl-6">
        <Link to="/legal" target="_blank" className="underline">
          {t("charity.contacts.terms", "Terms")}
        </Link>
        <Link to="/privacy" target="_blank" className="underline">
          {t("charity.contacts.privacy", "Privacy Policy")}
        </Link>
      </p>
    </div>
  );
}

/**
 * Landing page of the links in emails about a change of a charity's contacts.
 * It waits for a click, because mail scanners open links by themselves.
 * @param props - Which link this is
 * @returns The page
 */
const ContactChangeLink: React.FC<ContactChangeLinkProps> = ({ action }) => {
  const { t, language } = useTranslation();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ContactChangeOutcome | null>(null);

  const [textConsent, setTextConsent] = useState(false);

  const handleConsent = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setTextConsent(event.target.checked);
    },
    [],
  );

  const handleClick = useCallback(async () => {
    setBusy(true);
    setOutcome(
      await openContactChangeLink(
        action,
        token,
        action === "confirm" ? textConsent : undefined,
      ),
    );
    setBusy(false);
  }, [action, token, textConsent]);

  const isConfirm = action === "confirm";
  let title = isConfirm
    ? t("charity.contactLink.confirmTitle", "Confirm your email address")
    : t("charity.contactLink.cancelTitle", "Cancel this contact change?");
  let body = isConfirm
    ? t(
        "charity.contactLink.confirmBody",
        "Confirm to become a security contact for this charity. The change takes effect 72 hours later.",
      )
    : t(
        "charity.contactLink.cancelBody",
        "The charity's current contacts stay in place.",
      );

  if (outcome?.ok === true) {
    title = isConfirm
      ? t("charity.contactLink.confirmed", "Email address confirmed")
      : t("charity.contactLink.cancelled", "Change cancelled");
    if (isConfirm && outcome.effectiveAt !== undefined) {
      body = t(
        "charity.contactLink.confirmedBody",
        "The change takes effect on {{date}}. The charity's current contacts can cancel it until then.",
        {
          date: new Date(outcome.effectiveAt).toLocaleString(language, {
            dateStyle: "long",
            timeStyle: "short",
          }),
        },
      );
    }
  }

  return (
    <div className="min-h-screen bg-surface-base flex items-center justify-center px-4 py-12">
      <Card hover={false} className="w-full max-w-md p-8 text-center">
        <h1 className="text-lg font-semibold text-content-primary">{title}</h1>
        <p className="mt-2 text-sm text-content-secondary">{body}</p>
        {outcome?.ok === false && (
          <p className="mt-4 text-sm text-red-600" role="alert">
            {outcome.error}
          </p>
        )}
        {isConfirm && outcome?.ok !== true && (
          <TextConsentField checked={textConsent} onChange={handleConsent} />
        )}
        {outcome?.ok !== true && (
          <Button
            onClick={handleClick}
            disabled={busy}
            variant={isConfirm ? "primary" : "danger"}
            className="mt-6"
            fullWidth
          >
            {isConfirm
              ? t("charity.contactLink.confirmButton", "Confirm")
              : t("charity.contacts.cancelChange", "Cancel this change")}
          </Button>
        )}
      </Card>
    </div>
  );
};

export default ContactChangeLink;
