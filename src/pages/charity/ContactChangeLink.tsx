import React, { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";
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

  const handleClick = useCallback(async () => {
    setBusy(true);
    setOutcome(await openContactChangeLink(action, token));
    setBusy(false);
  }, [action, token]);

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
