import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  jest,
} from "@jest/globals";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ENV } from "@/config/env";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { JEV_QUESTION_IDS } from "@/lib/privateGiving/receipt/jevQuestions";
import {
  analyzeReceipt,
  suggestRecord,
} from "@/lib/privateGiving/receipt/receiptExtract";
import { GiftRecordForm } from "../GiftRecordForm";

const mockUseAuth = jest.mocked(useAuth);

const RAW_GIVEBUTTER_RECEIPT = `From: Hope Kitchen via Givebutter <receipts@givebutter.com>
Date: Mon, Dec 15, 2026 at 10:04 AM
To: Maya Lin <maya.lin@personalmail.com>

Dear Maya Lin,
Thank you for your gift to Hope Kitchen!
Billing Address: 742 Evergreen Terrace, Springfield, IL 62704
Phone: (415) 555-0194
Paid with Visa ending in 4242
Donation amount: $100.00
Givebutter tip: $5.00
Total charged: $105.00
Date: December 15, 2026
Hope Kitchen is a 501(c)(3) organization, EIN 12-3456789.
No goods or services were provided in exchange for this contribution.
Transaction ID: GB-88421`;

describe("JevReceiptHelper in GiftRecordForm", () => {
  const originalFlag = ENV.ENABLE_PRIVATE_GIVING_JEV;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    mockUseAuth.mockReturnValue({
      ...mockUseAuth(),
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        email: "maya.lin@personalmail.com",
        user_metadata: { full_name: "Maya Lin" },
      },
    } as unknown as ReturnType<typeof useAuth>);

    jest.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: {
        session: { access_token: "signed-in-jwt" } as never,
      },
      error: null,
    });
  });

  afterEach(() => {
    Object.assign(ENV, { ENABLE_PRIVATE_GIVING_JEV: originalFlag });
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("is completely hidden when VITE_ENABLE_PRIVATE_GIVING_JEV is false (default)", () => {
    Object.assign(ENV, { ENABLE_PRIVATE_GIVING_JEV: false });
    const mockFetch = jest.fn<typeof fetch>();
    globalThis.fetch = mockFetch;

    const findings = analyzeReceipt(RAW_GIVEBUTTER_RECEIPT);
    const { record, prefilled } = suggestRecord(findings);

    render(
      <MemoryRouter>
        <GiftRecordForm
          initial={record}
          prefilled={prefilled}
          findings={findings}
          receiptKind="email"
          receiptText={RAW_GIVEBUTTER_RECEIPT}
          records={[]}
          onSave={() => Promise.resolve()}
          onCancel={() => {
            // noop
          }}
        />
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("button", { name: /get extra help/i }),
    ).not.toBeInTheDocument();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("never runs automatically on receipt open, shows redacted preview, requires separate explicit consent, and only pre-fills blank fields", async () => {
    Object.assign(ENV, {
      ENABLE_PRIVATE_GIVING_JEV: true,
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "sb_publishable_test",
    });

    const mockFetch = jest.fn<typeof fetch>((_url, init) => {
      const sentBody = JSON.parse(String(init?.body ?? "{}")) as {
        model: string;
        state: { receipt_text: string };
        questions: Record<string, { criteria: Record<string, string> }>;
      };
      const orgOptionKey = Object.keys(
        sentBody.questions[JEV_QUESTION_IDS.charityName]?.criteria ?? {},
      )[0];

      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            answers: {
              [JEV_QUESTION_IDS.isSingleCandidateCharity]: {
                type: "noul",
                noul: 0.96,
              },
              [JEV_QUESTION_IDS.hasCharityName]: { type: "noul", noul: 0.96 },
              ...(orgOptionKey
                ? {
                    [JEV_QUESTION_IDS.charityName]: {
                      type: "choice",
                      choice: orgOptionKey,
                      probabilities: { [orgOptionKey]: 0.96 },
                    },
                  }
                : {}),
              [JEV_QUESTION_IDS.statesDeductibleAmount]: {
                type: "noul",
                noul: 0.11,
              },
            },
          }),
      } as unknown as Response);
    });
    globalThis.fetch = mockFetch;

    const onSave = jest.fn(() => Promise.resolve());
    const findings = analyzeReceipt(RAW_GIVEBUTTER_RECEIPT);
    const { record, prefilled } = suggestRecord(findings);

    // Local reader leaves charity_name blank because Givebutter platform sent it
    expect(record.charity_name).toBeUndefined();

    render(
      <MemoryRouter>
        <GiftRecordForm
          initial={record}
          prefilled={prefilled}
          findings={findings}
          receiptKind="email"
          receiptText={RAW_GIVEBUTTER_RECEIPT}
          records={[]}
          onSave={onSave}
          onCancel={() => {
            // noop
          }}
        />
      </MemoryRouter>,
    );

    // Must NOT call fetch automatically on open
    expect(mockFetch).not.toHaveBeenCalled();

    // Open the redaction preview
    fireEvent.click(
      screen.getByRole("button", { name: /get extra help \(redacted\)/i }),
    );
    expect(mockFetch).not.toHaveBeenCalled();

    const previewBox = screen.getByLabelText(
      /exact redacted text to send/i,
    ) as HTMLTextAreaElement;
    // Verify PII was redacted in browser BEFORE displaying preview
    expect(previewBox.value).not.toContain("Maya Lin");
    expect(previewBox.value).not.toContain("maya.lin@personalmail.com");
    expect(previewBox.value).not.toContain("742 Evergreen Terrace");
    expect(previewBox.value).not.toContain("555-0194");
    expect(previewBox.value).not.toContain("4242");
    expect(previewBox.value).not.toContain("GB-88421");
    expect(previewBox.value).toContain("Hope Kitchen");

    // Approve button must be disabled until separate consent checkbox is ticked
    const sendButton = screen.getByRole("button", {
      name: /approve and send redacted text/i,
    });
    expect(sendButton).toBeDisabled();

    const consentCheckbox = screen.getByRole("checkbox", {
      name: /explicitly consent to sending it to typesafe/i,
    });
    fireEvent.click(consentCheckbox);
    expect(sendButton).toBeEnabled();

    fireEvent.click(sendButton);

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    // Verify outbound payload pinned jev-1.16.0 and carried zero donor PII
    const [, sentInit] = mockFetch.mock.calls[0];
    const sentPayloadText = String(sentInit?.body ?? "");
    expect(sentPayloadText).toContain('"model":"jev-1.16.0"');
    expect(sentPayloadText).not.toContain("Maya Lin");
    expect(sentPayloadText).not.toContain("maya.lin@personalmail.com");
    expect(sentPayloadText).not.toContain("GB-88421");

    // Charity field is now pre-filled for donor review, and onSave was NEVER auto-triggered
    const charityInput = screen.getByLabelText("Charity") as HTMLInputElement;
    await waitFor(() => {
      expect(charityInput.value).toBe("Hope Kitchen");
    });
    const deductibleInput = screen.getByLabelText(
      "Deductible amount stated",
    ) as HTMLInputElement;
    expect(deductibleInput.value).toBe("");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("resets consent whenever the donor edits the redacted text", () => {
    Object.assign(ENV, {
      ENABLE_PRIVATE_GIVING_JEV: true,
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "sb_publishable_test",
    });

    const findings = analyzeReceipt(RAW_GIVEBUTTER_RECEIPT);
    const { record, prefilled } = suggestRecord(findings);

    render(
      <MemoryRouter>
        <GiftRecordForm
          initial={record}
          prefilled={prefilled}
          findings={findings}
          receiptKind="email"
          receiptText={RAW_GIVEBUTTER_RECEIPT}
          records={[]}
          onSave={() => Promise.resolve()}
          onCancel={() => {
            // noop
          }}
        />
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /get extra help \(redacted\)/i }),
    );

    const previewBox = screen.getByLabelText(
      /exact redacted text to send/i,
    ) as HTMLTextAreaElement;
    const consentCheckbox = screen.getByRole("checkbox", {
      name: /explicitly consent to sending it to typesafe/i,
    });
    const sendButton = screen.getByRole("button", {
      name: /approve and send redacted text/i,
    });

    fireEvent.click(consentCheckbox);
    expect(consentCheckbox).toBeChecked();
    expect(sendButton).toBeEnabled();

    fireEvent.change(previewBox, {
      target: { value: `${previewBox.value}\nAdded note` },
    });

    expect(consentCheckbox).not.toBeChecked();
    expect(sendButton).toBeDisabled();
  });
});
