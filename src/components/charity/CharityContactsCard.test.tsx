import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import type { CharityContact } from "@/services/charityContactService";
import { CharityContactsCard } from "./CharityContactsCard";

interface Reply {
  data: unknown;
  error: unknown;
}

const invoke = jest.fn<(_name: string, _args: unknown) => Promise<Reply>>();
const rpc = jest.fn<(_name: string) => Promise<Reply>>();
Object.assign(supabase, { functions: { invoke }, rpc });

const representative: CharityContact = {
  contact: "authorized_representative",
  name: "Ann",
  email: "ann@example.org",
  phone: null,
  change_status: null,
  new_name: null,
  new_email: null,
  effective_at: null,
};
const second: CharityContact = {
  ...representative,
  contact: "second_contact",
  name: "Bob",
  email: "bob@example.org",
  phone: "+12025550123",
};

/**
 * Renders the card with the given contacts on file.
 * @param contacts - What the database returns
 */
function renderCard(contacts: CharityContact[]): void {
  rpc.mockResolvedValue({ data: contacts, error: null });
  render(
    <MemoryRouter>
      <CharityContactsCard />
    </MemoryRouter>,
  );
}

describe("CharityContactsCard", () => {
  beforeEach(() => {
    rpc.mockReset();
    invoke.mockReset();
    invoke.mockResolvedValue({ data: { success: true }, error: null });
  });

  it("requests a change of the representative", async () => {
    renderCard([representative, second]);
    expect(await screen.findByText("+12025550123")).toBeTruthy();
    fireEvent.click((await screen.findAllByText("Change"))[0]);
    fireEvent.change(screen.getByLabelText("Full name"), {
      target: { value: "Dee" },
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "dee@example.org" },
    });
    fireEvent.click(screen.getByText("Request change"));

    await waitFor(() => {
      expect(rpc).toHaveBeenCalledTimes(2);
    });
    expect(invoke).toHaveBeenCalledWith("charity-contact-change", {
      body: {
        action: "request",
        contact: "authorized_representative",
        name: "Dee",
        email: "dee@example.org",
        phone: "",
        textConsent: false,
      },
    });
  });

  it("keeps the form open when the request is refused", async () => {
    invoke.mockResolvedValue({ data: null, error: { message: "Refused" } });
    renderCard([representative, second]);
    fireEvent.click((await screen.findAllByText("Change"))[1]);
    // The mocked Input leaves helperText on the input as an attribute.
    expect(
      screen.getByLabelText("Phone (optional)").getAttribute("helpertext"),
    ).toMatch(/only if the owner of the number ticks the box/);
    const consent = screen.getByRole("checkbox") as HTMLInputElement;
    expect(consent.checked).toBe(false);
    fireEvent.submit(screen.getByRole("form"));
    expect(await screen.findByText("Refused")).toBeTruthy();
    fireEvent.click(screen.getByText("Cancel"));
    expect(screen.getByText("Bob")).toBeTruthy();
  });

  it("sends consent only when the box is ticked", async () => {
    renderCard([representative, second]);
    fireEvent.click((await screen.findAllByText("Change"))[0]);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(screen.getByRole("form"));

    await waitFor(() => {
      expect(invoke).toHaveBeenCalled();
    });
    expect(invoke.mock.calls[0][1]).toMatchObject({
      body: { textConsent: true },
    });
  });

  it("shows a change on hold and cancels it", async () => {
    renderCard([
      representative,
      {
        ...second,
        change_status: "hold",
        new_name: "Cy",
        new_email: "cy@example.org",
        effective_at: "2027-01-04T12:00:00.000Z",
      },
    ]);
    expect(
      await screen.findByText(/Changes to Cy \(cy@example\.org\)/),
    ).toBeTruthy();
    fireEvent.click(screen.getByText("Cancel this change"));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith("charity-contact-change", {
        body: { action: "cancel", contact: "second_contact" },
      });
    });
  });

  it("shows a change that waits for the new contact, and a missing contact", async () => {
    renderCard([
      representative,
      {
        ...second,
        name: null,
        email: null,
        change_status: "pending_email_confirmation",
        new_name: "Cy",
        new_email: "cy@example.org",
      },
    ]);
    expect(await screen.findByText(/Waiting for Cy/)).toBeTruthy();
    expect(screen.getByText("Not set")).toBeTruthy();
  });

  it("says when the contacts cannot be loaded", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    render(
      <MemoryRouter>
        <CharityContactsCard />
      </MemoryRouter>,
    );
    expect(
      await screen.findByText("Could not load your contacts."),
    ).toBeTruthy();
  });
});
