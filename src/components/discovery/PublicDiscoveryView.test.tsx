import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { jest } from "@jest/globals";
import { useCharityOrganizationSearch } from "@/hooks/useCharityOrganizationSearch";
import { PublicDiscoveryView } from "./PublicDiscoveryView";

const mockSearch = jest.mocked(useCharityOrganizationSearch);

describe("PublicDiscoveryView", () => {
  it("renders the hero headline", () => {
    render(
      <MemoryRouter>
        <PublicDiscoveryView />
      </MemoryRouter>,
    );
    expect(
      screen.getByText("Transparent giving. Measurable change."),
    ).toBeInTheDocument();
  });

  it("renders hero CTAs for tracking giving and looking up nonprofits", () => {
    render(
      <MemoryRouter>
        <PublicDiscoveryView />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("link", { name: "Track your giving" }),
    ).toHaveAttribute("href", "/contributions");
    expect(
      screen.getByRole("link", { name: "Look up a nonprofit" }),
    ).toHaveAttribute("href", "#discover");
  });

  it("renders the Available today summary before stats meet threshold", () => {
    render(
      <MemoryRouter>
        <PublicDiscoveryView />
      </MemoryRouter>,
    );
    expect(screen.getByText("Available today")).toBeInTheDocument();
    expect(screen.getByText("Private giving records")).toBeInTheDocument();
    expect(screen.getByText("Public registry lookup")).toBeInTheDocument();
  });

  it("renders the WhyGiveProtocolRail in the side rail", () => {
    render(
      <MemoryRouter>
        <PublicDiscoveryView />
      </MemoryRouter>,
    );
    expect(screen.getByText("Why Give Protocol")).toBeInTheDocument();
  });

  it("omits the Platform News card when there is no news to show", () => {
    render(
      <MemoryRouter>
        <PublicDiscoveryView />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Platform News")).not.toBeInTheDocument();
  });

  it("renders tab semantics with a labelled tabpanel", () => {
    render(
      <MemoryRouter>
        <PublicDiscoveryView />
      </MemoryRouter>,
    );
    const panel = screen.getByRole("tabpanel");
    const tab = screen.getByRole("tab", { name: "Charities" });
    expect(panel).toHaveAttribute("aria-labelledby", tab.id);
    expect(tab).toHaveAttribute("aria-controls", panel.id);
  });

  it("does not show cold-start counters while stats are unavailable", () => {
    render(
      <MemoryRouter>
        <PublicDiscoveryView />
      </MemoryRouter>,
    );
    expect(
      screen.queryByText("Verified organizations"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Available today")).toBeInTheDocument();
  });

  it("renders the Give Protocol label", () => {
    render(
      <MemoryRouter>
        <PublicDiscoveryView />
      </MemoryRouter>,
    );
    expect(screen.getByText("Give Protocol")).toBeInTheDocument();
  });

  it("shows empty-state message only when filter is active", () => {
    render(
      <MemoryRouter>
        <PublicDiscoveryView />
      </MemoryRouter>,
    );
    // Without an active filter, the empty-state message should not appear
    expect(
      screen.queryByText(/No organizations match that search yet/),
    ).not.toBeInTheDocument();
  });

  describe("search behaviour", () => {
    const loadMore = jest.fn();

    beforeEach(() => {
      loadMore.mockReset();
      mockSearch.mockReset();
      mockSearch.mockReturnValue({
        organizations: [],
        loading: false,
        hasMore: false,
        error: null,
        loadMore,
      });
    });

    /** Renders the discovery view inside a router. */
    function renderView() {
      return render(
        <MemoryRouter>
          <PublicDiscoveryView />
        </MemoryRouter>,
      );
    }

    it("never silently restricts results to one country", () => {
      renderView();
      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({ filterCountry: "", filterState: "" }),
      );
    });

    it("keeps showing the featured section for a single-character term", () => {
      renderView();
      fireEvent.change(screen.getByPlaceholderText("Search charities..."), {
        target: { value: "a" },
      });
      expect(
        screen.queryByLabelText("Charity results"),
      ).not.toBeInTheDocument();
      expect(
        screen.getByText("Type at least 2 characters to search."),
      ).toBeInTheDocument();
    });

    it("switches to results once the term has 2+ characters", () => {
      renderView();
      fireEvent.change(screen.getByPlaceholderText("Search charities..."), {
        target: { value: "ab" },
      });
      expect(screen.getByLabelText("Charity results")).toBeInTheDocument();
      expect(
        screen.getByText(/No organizations match that search yet/),
      ).toBeInTheDocument();
    });

    it("shows an error message when the search fails", () => {
      mockSearch.mockReturnValue({
        organizations: [],
        loading: false,
        hasMore: false,
        error: "Failed to search organizations",
        loadMore,
      });
      renderView();
      fireEvent.change(screen.getByPlaceholderText("Search charities..."), {
        target: { value: "water" },
      });
      expect(screen.getByRole("alert")).toHaveTextContent(
        "We couldn't run that search.",
      );
      expect(
        screen.queryByText(/No organizations match that search yet/),
      ).not.toBeInTheDocument();
    });

    it("offers Load More when more results exist", () => {
      mockSearch.mockReturnValue({
        organizations: [],
        loading: false,
        hasMore: true,
        error: null,
        loadMore,
      });
      renderView();
      fireEvent.change(screen.getByPlaceholderText("Search charities..."), {
        target: { value: "water" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Load More" }));
      expect(loadMore).toHaveBeenCalledTimes(1);
    });

    it("adds an HQ location filter and treats it as active", () => {
      renderView();
      const input = screen.getByPlaceholderText("City, state, or country...");
      fireEvent.change(input, { target: { value: "CA" } });
      fireEvent.click(screen.getByRole("button", { name: "Add location" }));
      expect(screen.getByLabelText("Charity results")).toBeInTheDocument();
    });

    it("activates filtered results and renders fetched platform charities when On Platform is toggled alone", () => {
      mockSearch.mockImplementation((params) => ({
        organizations: params.onPlatformOnly
          ? [
              {
                id: "org-1",
                ein: "12-3456789",
                name: "Clean Water Foundation",
                city: "Austin",
                state: "TX",
                zip: "73301",
                ntee_cd: "C30",
                deductibility: "1",
                is_on_platform: true,
                platform_charity_id: "profile-1",
                rank: 0,
                country: "US",
                registry_source: "IRS_BMF",
                data_source: null,
                data_vintage: null,
                last_synced_at: null,
                is_claimed: true,
              },
            ]
          : [],
        loading: false,
        hasMore: false,
        error: null,
        loadMore,
      }));
      renderView();

      fireEvent.click(screen.getByRole("checkbox", { name: /On Platform/i }));

      expect(mockSearch).toHaveBeenLastCalledWith(
        expect.objectContaining({
          searchTerm: "",
          filterState: "",
          filterCountry: "",
          onPlatformOnly: true,
        }),
      );
      expect(screen.getByLabelText("Charity results")).toBeInTheDocument();
      expect(screen.getByText("Clean Water Foundation")).toBeInTheDocument();
    });
  });
});
