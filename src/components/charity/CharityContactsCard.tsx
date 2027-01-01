import React, { useCallback, useEffect, useState } from "react";
import { Clock, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { useTranslation } from "@/hooks/useTranslation";
import {
  cancelContactChange,
  fetchCharityContacts,
  requestContactChange,
  type CharityContact,
  type ContactKind,
} from "@/services/charityContactService";

/**
 * Portal card with the charity's authorized representative and second contact.
 * Replacing either one waits 72 hours after the new contact confirms their
 * email address.
 * @returns The card
 */
export const CharityContactsCard: React.FC = () => {
  const { t } = useTranslation();
  const [contacts, setContacts] = useState<CharityContact[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ContactKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setContacts(await fetchCharityContacts());
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleEdit = useCallback((contact: ContactKind) => {
    setError(null);
    setEditing(contact);
  }, []);

  const handleClose = useCallback(() => {
    setEditing(null);
  }, []);

  const handleRequested = useCallback(async () => {
    setEditing(null);
    await refresh();
  }, [refresh]);

  const handleCancelChange = useCallback(
    async (contact: ContactKind) => {
      const result = await cancelContactChange(contact);
      setError(result.ok ? null : result.error);
      await refresh();
    },
    [refresh],
  );

  return (
    <Card hover={false} className="p-5">
      <div className="flex items-center gap-2 mb-1">
        <Users className="h-5 w-5 text-content-secondary" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-content-primary">
          {t("charity.contacts.title", "Security contacts")}
        </h3>
      </div>
      <p className="text-xs text-content-muted mb-4">
        {t(
          "charity.contacts.intro",
          "These two people receive security notices, including changes to where donations are paid. A change takes effect 72 hours after the new contact confirms their email address.",
        )}
      </p>
      {error !== null && (
        <p className="mb-3 text-sm text-red-600" role="alert">
          {error}
        </p>
      )}
      {loading && (
        <div className="h-16 bg-surface-sunken rounded animate-pulse" />
      )}
      {!loading && contacts === null && (
        <p className="text-sm text-red-600" role="alert">
          {t("charity.contacts.loadError", "Could not load your contacts.")}
        </p>
      )}
      <div className="space-y-4">
        {(contacts ?? []).map((contact) =>
          editing === contact.contact ? (
            <ContactForm
              key={contact.contact}
              contact={contact.contact}
              onClose={handleClose}
              onRequested={handleRequested}
            />
          ) : (
            <ContactRow
              key={contact.contact}
              contact={contact}
              onEdit={handleEdit}
              onCancelChange={handleCancelChange}
            />
          ),
        )}
      </div>
    </Card>
  );
};

/**
 * The label of a contact, translated.
 * @param contact - The contact
 * @returns The label
 */
function useContactLabel(contact: ContactKind): string {
  const { t } = useTranslation();
  return contact === "authorized_representative"
    ? t("charity.contacts.representative", "Authorized representative")
    : t("charity.contacts.second", "Second contact");
}

interface ContactRowProps {
  contact: CharityContact;
  onEdit: (_contact: ContactKind) => void;
  onCancelChange: (_contact: ContactKind) => Promise<void>;
}

/** One contact, with its open change or a button to start one. */
function ContactRow({ contact, onEdit, onCancelChange }: ContactRowProps) {
  const { t } = useTranslation();
  const label = useContactLabel(contact.contact);
  const [cancelling, setCancelling] = useState(false);

  const handleEdit = useCallback(() => {
    onEdit(contact.contact);
  }, [onEdit, contact.contact]);

  const handleCancel = useCallback(async () => {
    setCancelling(true);
    await onCancelChange(contact.contact);
    setCancelling(false);
  }, [onCancelChange, contact.contact]);

  return (
    <section aria-label={label} className="space-y-2">
      <p className="text-xs text-content-muted">{label}</p>
      <p className="text-sm text-content-primary break-words">
        {contact.name ?? t("charity.contacts.missing", "Not set")}
        {contact.email !== null && (
          <span className="block text-content-secondary">{contact.email}</span>
        )}
        {contact.phone !== null && (
          <span className="block text-content-secondary">{contact.phone}</span>
        )}
      </p>
      {contact.change_status !== null && <OpenChange contact={contact} />}
      {contact.change_status === null ? (
        <Button variant="secondary" size="sm" onClick={handleEdit}>
          {t("charity.contacts.change", "Change")}
        </Button>
      ) : (
        <Button
          variant="danger"
          size="sm"
          onClick={handleCancel}
          disabled={cancelling}
        >
          {t("charity.contacts.cancelChange", "Cancel this change")}
        </Button>
      )}
    </section>
  );
}

/** What is happening with a requested change. */
function OpenChange({ contact }: { contact: CharityContact }) {
  const { t, language } = useTranslation();
  const values = {
    name: contact.new_name ?? "",
    email: contact.new_email ?? "",
  };
  return (
    <p className="flex items-start gap-2 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40 rounded-lg text-xs text-amber-800 dark:text-amber-200">
      <Clock className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
      {contact.effective_at === null
        ? t(
            "charity.contacts.waitingForEmail",
            "Waiting for {{name}} ({{email}}) to confirm their email address.",
            values,
          )
        : t(
            "charity.contacts.onHold",
            "Changes to {{name}} ({{email}}) on {{date}}.",
            {
              ...values,
              date: new Date(contact.effective_at).toLocaleString(language, {
                dateStyle: "long",
                timeStyle: "short",
              }),
            },
          )}
    </p>
  );
}

interface ContactFormProps {
  contact: ContactKind;
  onClose: () => void;
  onRequested: () => Promise<void>;
}

/** Optional, unticked agreement to security texts, with the legal pages. */
function TextConsentField() {
  const { t } = useTranslation();
  return (
    <div className="space-y-1 text-xs text-content-secondary">
      <label className="flex items-start gap-2">
        <input type="checkbox" name="textConsent" className="mt-0.5" />
        <span>
          {t(
            "charity.contacts.textConsent",
            "This is my own mobile number, and I agree to receive security text messages from Give Protocol about changes to payout details and security contacts. Message frequency varies. Message and data rates may apply. Reply STOP to end. For help, email support@giveprotocol.io. Agreeing is optional.",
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

/** Form to name a new contact. */
function ContactForm({ contact, onClose, onRequested }: ContactFormProps) {
  const { t } = useTranslation();
  const label = useContactLabel(contact);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      setSending(true);
      setError(null);
      const result = await requestContactChange({
        contact,
        name: String(form.get("name") ?? ""),
        email: String(form.get("email") ?? ""),
        phone: String(form.get("phone") ?? ""),
        textConsent: form.get("textConsent") === "on",
      });
      setSending(false);
      if (result.ok) {
        await onRequested();
      } else {
        setError(result.error);
      }
    },
    [contact, onRequested],
  );

  return (
    <form
      onSubmit={handleSubmit}
      aria-label={label}
      className="space-y-3 p-4 border border-line-subtle rounded-lg"
    >
      <p className="text-xs text-content-muted">{label}</p>
      <Input
        name="name"
        label={t("charity.contacts.name", "Full name")}
        maxLength={200}
        required
      />
      <Input
        name="email"
        type="email"
        label={t("charity.contacts.email", "Email address")}
        maxLength={200}
        required
      />
      <Input
        name="phone"
        type="tel"
        label={t("charity.contacts.phone", "Phone (optional)")}
        helperText={t(
          "charity.contacts.phoneHelp",
          "We send texts only if the owner of the number ticks the box below.",
        )}
        maxLength={200}
      />
      <TextConsentField />
      {error !== null && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={sending}>
          {t("charity.contacts.request", "Request change")}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {t("common.cancel", "Cancel")}
        </Button>
      </div>
    </form>
  );
}
