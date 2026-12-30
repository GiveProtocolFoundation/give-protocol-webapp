import { describe, it, expect, afterEach } from "@jest/globals";
import type { Event } from "@sentry/react";
import {
  filterPrivateGivingBreadcrumb,
  scrubPrivateGivingEvent,
} from "../sentry";
import { setPrivateRecordsActiveInMemory } from "../privateGiving/constants";

/**
 * Sentry must never receive receipt text, file names, field values or
 * decrypted data from the private giving page.
 */
describe("Sentry on the private giving page", () => {
  afterEach(() => {
    setPrivateRecordsActiveInMemory(false);
    window.history.pushState({}, "", "/");
  });

  it("drops breadcrumbs recorded on the private giving page or while unlocked private records are active on the dashboard", () => {
    const crumb = { category: "ui.input", message: "input#pg-charity-name" };
    expect(filterPrivateGivingBreadcrumb(crumb)).toBe(crumb);
    window.history.pushState({}, "", "/give-dashboard/private-records");
    expect(filterPrivateGivingBreadcrumb(crumb)).toBeNull();
    window.history.pushState({}, "", "/donor/private-giving");
    expect(filterPrivateGivingBreadcrumb(crumb)).toBeNull();
    window.history.pushState({}, "", "/give-dashboard");
    expect(filterPrivateGivingBreadcrumb(crumb)).toBe(crumb);
    setPrivateRecordsActiveInMemory(true);
    expect(filterPrivateGivingBreadcrumb(crumb)).toBeNull();
  });

  it("strips messages, request data, extra data and breadcrumbs, keeping code-only errors", () => {
    const event: Event = {
      message: "Hope Kitchen $100",
      breadcrumbs: [{ message: "receipt.pdf" }],
      request: {
        url: "https://giveprotocol.io/give-dashboard/private-records?x=1",
      },
      extra: { fileName: "my-church-receipt.pdf" },
      contexts: { custom: { charity: "Grace Chapel" } },
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Cannot read 'Grace Chapel' of undefined",
          },
          {
            type: "PrivateGivingError",
            value: "private_giving:record_invalid",
          },
        ],
      },
    };
    const scrubbed = scrubPrivateGivingEvent(event);
    const text = JSON.stringify(scrubbed);
    for (const secret of [
      "Hope Kitchen",
      "receipt.pdf",
      "my-church-receipt",
      "Grace Chapel",
      "x=1",
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(scrubbed.exception?.values?.[1].value).toBe(
      "private_giving:record_invalid",
    );
  });
});
