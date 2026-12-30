import { useEffect } from "react";

/**
 * Asks search engines not to list the current page.
 * @param isActive - Whether the page should stay out of search results
 */
export const useNoIndex = (isActive: boolean): void => {
  useEffect(() => {
    if (!isActive) return undefined;
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.appendChild(meta);
    return () => {
      meta.remove();
    };
  }, [isActive]);
};
