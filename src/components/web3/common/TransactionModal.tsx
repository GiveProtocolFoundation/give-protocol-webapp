import React, { useEffect, useId } from "react";
import { X } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { useTranslation } from "@/hooks/useTranslation";

interface TransactionModalProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

/** Top-right 44x44px close button shared by TransactionModal. */
const TransactionModalCloseButton: React.FC<{
  onClose: () => void;
  label: string;
}> = ({ onClose, label }) => (
  <button
    type="button"
    onClick={onClose}
    aria-label={label}
    className="absolute top-3 right-3 sm:top-4 sm:right-4 h-11 w-11 inline-flex items-center justify-center text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors z-10 bg-white/85 dark:bg-slate-800/85 backdrop-blur-sm rounded-full hover:bg-white dark:hover:bg-slate-700"
  >
    <X className="h-5 w-5" />
  </button>
);

/** Scrollable heading and body container inside TransactionModal. */
const TransactionModalBody: React.FC<{
  titleId: string;
  title: string;
  children: React.ReactNode;
}> = ({ titleId, title, children }) => (
  <div className="p-5 sm:p-8 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-8 flex-1 min-h-0 overflow-y-auto overscroll-contain">
    <h2
      id={titleId}
      className="text-xl sm:text-2xl font-semibold text-gray-900 dark:text-white mb-4 pr-10"
    >
      {title}
    </h2>
    {children}
  </div>
);

/**
 * Accessible modal container with a title bar, 44x44px close button, Escape-key
 * dismissal, and single scroll body for Web3 flows.
 * @param props - Component props.
 * @param props.title - Heading rendered at the top of the modal.
 * @param props.onClose - Handler invoked when the close button or Escape is triggered.
 * @param props.children - Modal body content.
 * @returns The modal element.
 */
export const TransactionModal: React.FC<TransactionModalProps> = ({
  title,
  onClose,
  children,
}) => {
  const { t } = useTranslation();
  const titleId = useId();

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    document.body.style.overflow = "hidden";

    /** Dismiss modal on Escape unless a nested wallet dialog is open above it. */
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        document.getElementById("wallet-modal-title")
      ) {
        return;
      }
      onClose();
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 z-50 animate-fadeIn overflow-hidden">
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 w-full h-full cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full max-w-md max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col"
      >
        <Card
          hover={false}
          className="w-full relative shadow-2xl rounded-2xl animate-slideIn flex flex-col flex-1 min-h-0 overflow-hidden dark:bg-slate-900"
        >
          <TransactionModalCloseButton
            onClose={onClose}
            label={t("modal.closeAriaLabel", "Close")}
          />
          <TransactionModalBody titleId={titleId} title={title}>
            {children}
          </TransactionModalBody>
        </Card>
      </div>
    </div>
  );
};
