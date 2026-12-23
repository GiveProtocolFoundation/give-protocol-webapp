import React from "react";
import { useTranslation } from "react-i18next";
import { Logo } from "@/components/Logo";

/**
 * The page where donors pay. It takes no payments yet and nothing links to it.
 * @returns The checkout page
 */
export const CheckoutPage: React.FC = () => {
  const { t } = useTranslation();
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-4 py-8 text-center">
      <Logo className="h-12 w-12" />
      <h1 className="font-serif text-3xl text-gray-900">
        {t("checkout.title")}
      </h1>
      <p className="text-gray-700">
        {t("checkout.closed")} {t("checkout.notCharged")}
      </p>
      <a
        href="/"
        className="rounded-md bg-emerald-700 px-5 py-3 font-medium text-white hover:bg-emerald-800"
      >
        {t("checkout.back")}
      </a>
    </main>
  );
};
