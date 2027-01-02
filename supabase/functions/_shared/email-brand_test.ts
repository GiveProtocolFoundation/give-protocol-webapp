import {
  assert,
  assertStringIncludes,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { brandedEmail } from "./email-brand.ts";

Deno.test("puts the content on the letterhead with a hosted logo", () => {
  const html = brandedEmail({ title: "Hello", body: "<p>Content</p>" });
  assertStringIncludes(html, "<title>Hello</title>");
  assertStringIncludes(html, "<p>Content</p>");
  assertStringIncludes(
    html,
    'src="https://giveprotocol.io/email/give-protocol-logo.png"',
  );
  // The name must be text, because many email apps block images at first.
  assertStringIncludes(html, ">Give Protocol</span>");
  // Gmail removes inlined images.
  assert(!html.includes("data:image"));
  assertStringIncludes(html, '<html lang="en" dir="ltr">');
});

Deno.test("keeps the language and direction of the reader", () => {
  const html = brandedEmail({ title: "", body: "", lang: "ar", dir: "rtl" });
  assertStringIncludes(html, '<html lang="ar" dir="rtl">');
  assertStringIncludes(html, 'valign="middle" align="left"');
});
