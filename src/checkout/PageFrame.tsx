import React from "react";
import { useTranslation } from "react-i18next";
import { Logo } from "@/components/Logo";

interface PageFrameProps {
  title: string;
  children: React.ReactNode;
}

/**
 * Logo, heading and the way back to the site
 * @param props - Heading and content
 * @returns Page
 */
export const PageFrame: React.FC<PageFrameProps> = ({ title, children }) => {
  const { t } = useTranslation();
  return (
    <main className="mx-auto min-h-screen max-w-md space-y-6 px-4 py-8">
      <header className="flex flex-col items-center gap-3 text-center">
        <Logo className="h-12 w-12" />
        <h1 className="font-serif text-3xl text-gray-900">{title}</h1>
      </header>
      {children}
      <p className="text-center">
        <a href="/" className="text-emerald-800 underline">
          {t("checkout.back")}
        </a>
      </p>
    </main>
  );
};
