/**
 * Entry of the checkout page. Everything imported here runs next to the
 * payment fields: no analytics, session replay or wallet code.
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { CheckoutPage } from "./CheckoutPage";
import { readCheckoutConfig } from "./config";
import { initCheckoutI18n } from "./i18n";

const container = document.getElementById("root");
if (!container) throw new Error("Root element not found");

initCheckoutI18n();
createRoot(container).render(
  <StrictMode>
    <CheckoutPage config={readCheckoutConfig()} />
  </StrictMode>,
);
