import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import ContactChangeLink from "./ContactChangeLink";

interface Reply {
  data: unknown;
  error: unknown;
}

const invoke = jest.fn<(_name: string, _args: unknown) => Promise<Reply>>();
Object.assign(supabase, { functions: { invoke } });

/**
 * Opens an email link.
 * @param action - Which link
 */
function openLink(action: "confirm" | "cancel"): void {
  render(
    <MemoryRouter initialEntries={["/link?token=tok"]}>
      <ContactChangeLink action={action} />
    </MemoryRouter>,
  );
}

describe("ContactChangeLink", () => {
  beforeEach(() => {
    invoke.mockReset();
  });

  it("confirms only after a click", async () => {
    invoke.mockResolvedValue({
      data: { success: true, effectiveAt: "2027-01-04T12:00:00.000Z" },
      error: null,
    });
    openLink("confirm");
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Confirm"));
    expect(await screen.findByText("Email address confirmed")).toBeTruthy();
    expect(screen.getByText(/2027/)).toBeTruthy();
    expect(screen.queryByText("Confirm")).toBeNull();
  });

  it("cancels a change", async () => {
    invoke.mockResolvedValue({ data: { success: true }, error: null });
    openLink("cancel");
    fireEvent.click(screen.getByText("Cancel this change"));
    expect(await screen.findByText("Change cancelled")).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("charity-contact-change", {
      body: { action: "cancel", token: "tok" },
    });
  });

  it("shows why a link failed", async () => {
    invoke.mockResolvedValue({ data: null, error: { message: "Expired" } });
    openLink("confirm");
    fireEvent.click(screen.getByText("Confirm"));
    expect(await screen.findByText("Expired")).toBeTruthy();
  });
});
