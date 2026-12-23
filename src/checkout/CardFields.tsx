import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PaymentMethodProps } from "./PaymentMethods";
import type {
  CardFieldElement,
  CardFieldsState,
  CardFieldType,
  CardSession,
} from "./paypal/types";
import { TextField } from "./TextField";

const FIELD_TYPES: readonly CardFieldType[] = ["number", "expiry", "cvv"];
/** 16px keeps iOS from zooming in on a focused field */
const FIELD_STYLE = {
  input: { fontSize: "16px", padding: "12px", color: "#111827" },
  ".invalid": { color: "#b91c1c" },
};

/**
 * Card form. Each field is a frame served by PayPal, so the card number never
 * reaches our code.
 * @param props - SDK, checkout steps and the donor's name
 * @returns Card fields and the pay button
 */
export const CardFields: React.FC<
  PaymentMethodProps & { payLabel: string }
> = ({ sdk, checkout, donorName, canPay, isBusy, payLabel }) => {
  const { t } = useTranslation();
  const session = useRef<CardSession | null>(null);
  const validity = useRef<CardFieldsState | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const [postalCode, setPostalCode] = useState("");
  const [isIncomplete, setIsIncomplete] = useState(false);

  useEffect(
    /** Put PayPal's card fields on the page */
    function mountFields() {
      const current = sdk.createCardFieldsOneTimePaymentSession();
      session.current = current;
      validity.current = null;
      const labels: Record<CardFieldType, string> = {
        number: t("checkout.card.number"),
        expiry: t("checkout.card.expiry"),
        cvv: t("checkout.card.cvv"),
      };
      /** Create one field and put it in its place */
      const mount = (type: CardFieldType): CardFieldElement => {
        const field = current.createCardFieldsComponent({
          type,
          placeholder: type === "expiry" ? "MM/YY" : "",
          ariaLabel: labels[type],
          style: FIELD_STYLE,
        });
        container.current
          ?.querySelector(`[data-field="${type}"]`)
          ?.appendChild(field);
        return field;
      };
      const fields = FIELD_TYPES.map(mount);
      current.on("validitychange", ({ data }) => {
        validity.current = data;
        setIsIncomplete(false);
      });
      /** Remove the card fields */
      const unmount = (): void => {
        for (const field of fields) {
          field.destroy();
          field.remove();
        }
        current.destroy();
      };
      return unmount;
    },
    [sdk, t],
  );

  const handlePostalCode = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) =>
      setPostalCode(event.target.value),
    [],
  );

  const handlePay = useCallback(async () => {
    if (!canPay() || !session.current) return;
    const isValid = FIELD_TYPES.every(
      (type) => validity.current?.[type].isValid,
    );
    setIsIncomplete(!isValid);
    if (!isValid) return;
    try {
      const { orderId } = await checkout.start("card");
      const trimmed = postalCode.trim();
      // Runs 3D Secure when the bank asks for it. Nothing is charged here.
      const { state, data } = await session.current.submit(orderId, {
        name: donorName,
        ...(trimmed && { billingAddress: { postalCode: trimmed } }),
      });
      if (state === "succeeded") await checkout.approve("card", orderId);
      else if (state === "canceled") checkout.stop("cancelled");
      else checkout.stop(data?.liabilityShift ? "authentication" : "declined");
    } catch {
      checkout.stop("start");
    }
  }, [canPay, checkout, donorName, postalCode]);

  return (
    <div ref={container} className="space-y-4">
      <div>
        <p className="mb-1 text-sm font-medium text-gray-700">
          {t("checkout.card.number")}
        </p>
        <div data-field="number" className="h-12" />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="mb-1 text-sm font-medium text-gray-700">
            {t("checkout.card.expiry")}
          </p>
          <div data-field="expiry" className="h-12" />
        </div>
        <div>
          <p className="mb-1 text-sm font-medium text-gray-700">
            {t("checkout.card.cvv")}
          </p>
          <div data-field="cvv" className="h-12" />
        </div>
      </div>
      <TextField
        label={t("checkout.card.postalCode")}
        value={postalCode}
        onChange={handlePostalCode}
        autoComplete="postal-code"
        maxLength={20}
      />
      {isIncomplete && (
        <p role="alert" className="text-sm text-red-700">
          {t("checkout.card.incomplete")}
        </p>
      )}
      <button
        type="button"
        onClick={handlePay}
        disabled={isBusy}
        className="w-full rounded-md bg-emerald-700 px-5 py-3 text-lg font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
      >
        {payLabel}
      </button>
    </div>
  );
};
