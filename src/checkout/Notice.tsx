import React from "react";

const TONES = {
  info: "border-gray-300 bg-gray-50 text-gray-800",
  error: "border-red-300 bg-red-50 text-red-800",
};

interface NoticeProps {
  tone: keyof typeof TONES;
  children: React.ReactNode;
}

/**
 * Message box that screen readers announce
 * @param props - Tone and content
 * @returns Message box
 */
export const Notice: React.FC<NoticeProps> = ({ tone, children }) => (
  <div
    role={tone === "error" ? "alert" : "status"}
    className={`rounded-md border p-4 text-sm ${TONES[tone]}`}
  >
    {children}
  </div>
);
