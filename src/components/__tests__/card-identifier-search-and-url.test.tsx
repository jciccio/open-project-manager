import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import KanbanBoard from "../KanbanBoard";
import ListView from "../views/ListView";
import CalendarView from "../views/CalendarView";
import { filterCards, findCardByParam } from "@/lib/cardFilter";
import { LanguageProvider } from "../LanguageProvider";
import { ThemeProvider } from "../ThemeProvider";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/projects/p1",
}));

const { mockArchiveCard, mockUnarchiveCard, mockGetCardByProjectAndParam } = vi.hoisted(() => ({
  mockArchiveCard: vi.fn(),
  mockUnarchiveCard: vi.fn(),
  mockGetCardByProjectAndParam: vi.fn(),
}));

vi.mock("@/actions/cards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/actions/cards")>();
  return {
    ...actual,
    archiveCard: (...args: Parameters<typeof actual.archiveCard>) => mockArchiveCard(...args),
    unarchiveCard: (...args: Parameters<typeof actual.unarchiveCard>) => mockUnarchiveCard(...args),
    getCardByProjectAndParam: (...args: Parameters<typeof actual.getCardByProjectAndParam>) =>
      mockGetCardByProjectAndParam(...args),
  };
});

function renderWithProviders(ui: React.ReactNode) {
  return render(
    <ThemeProvider>
      <LanguageProvider>{ui}</LanguageProvider>
    </ThemeProvider>
  );
}

const mockCards = [
  {
    id: "card-1",
    title: "Implement auth",
    description: "OAuth and session support",
    number: 42,
    priority: "HIGH",
    order: 0,
    projectId: "p1",
    columnId: "col-1",
    labels: [],
    assignees: [],
    comments: [],
    activities: [],
    links: [],
    attachments: [],
    outgoingRelations: [],
    incomingRelations: [],
  },
  {
    id: "card-2",
    title: "Refactor database",
    description: "Migrate schema",
    number: 101,
    priority: "MEDIUM",
    order: 1,
    projectId: "p1",
    columnId: "col-1",
    labels: [],
    assignees: [],
    comments: [],
    activities: [],
    links: [],
    attachments: [],
    outgoingRelations: [],
    incomingRelations: [],
  },
];

const mockProject = {
  id: "p1",
  name: "My Project",
  key: "OPM",
  color: "#6366f1",
  visibility: "PRIVATE",
  isArchived: false,
  members: [],
  cardTypes: [],
  savedViews: [],
  columns: [
    {
      id: "col-1",
      name: "To Do",
      group: "UNSTARTED",
      isDone: false,
      color: "#6366f1",
      order: 0,
      cards: mockCards,
    },
  ],
};

describe("Card search by identifier and bare number (#270)", () => {
  it("filterCards finds card by KEY-NNN identifier", () => {
    const results = filterCards(mockCards, {
      searchQuery: "OPM-42",
      projectKey: "OPM",
    });
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("card-1");
  });

  it("filterCards finds card by lowercase key and bare number", () => {
    const byLower = filterCards(mockCards, {
      searchQuery: "opm-42",
      projectKey: "OPM",
    });
    expect(byLower).toHaveLength(1);
    expect(byLower[0].id).toBe("card-1");

    const byBareNumber = filterCards(mockCards, {
      searchQuery: "42",
      projectKey: "OPM",
    });
    expect(byBareNumber).toHaveLength(1);
    expect(byBareNumber[0].id).toBe("card-1");

    const byHashNumber = filterCards(mockCards, {
      searchQuery: "#101",
      projectKey: "OPM",
    });
    expect(byHashNumber).toHaveLength(1);
    expect(byHashNumber[0].id).toBe("card-2");
  });

  it("findCardByParam resolves by identifier or bare number or ID", () => {
    expect(findCardByParam(mockCards, "OPM-42", "OPM")?.id).toBe("card-1");
    expect(findCardByParam(mockCards, "opm-101", "OPM")?.id).toBe("card-2");
    expect(findCardByParam(mockCards, "42", "OPM")?.id).toBe("card-1");
    expect(findCardByParam(mockCards, "#101", "OPM")?.id).toBe("card-2");
    expect(findCardByParam(mockCards, "card-1", "OPM")?.id).toBe("card-1");
  });

  it("ListView and CalendarView filter cards using identifier", () => {
    renderWithProviders(
      <ListView
        project={mockProject}
        onCardClick={vi.fn()}
        onRefresh={vi.fn()}
        searchQuery="OPM-42"
        priorityFilter="ALL"
      />
    );
    expect(screen.getByText("Implement auth")).toBeInTheDocument();
    expect(screen.queryByText("Refactor database")).not.toBeInTheDocument();
  });

  it("does not match all cards when search query is a substring of key or dash", () => {
    const cards = [
      { id: "c1", title: "Task 1", number: 42, priority: "NONE" },
      { id: "c2", title: "Task 2", number: 420, priority: "NONE" },
    ];
    expect(filterCards(cards, { searchQuery: "opm", projectKey: "OPM" })).toHaveLength(0);
    expect(filterCards(cards, { searchQuery: "op", projectKey: "OPM" })).toHaveLength(0);
    expect(filterCards(cards, { searchQuery: "-", projectKey: "OPM" })).toHaveLength(0);
    expect(filterCards(cards, { searchQuery: "OPM-42", projectKey: "OPM" }).map((c) => c.id)).toEqual(["c1"]);
  });

  it("CalendarView filters cards using identifier and projectKey", () => {
    const today = new Date().toISOString();
    const calendarCards = [
      { ...mockCards[0], dueDate: today },
      { ...mockCards[1], dueDate: today },
    ];
    const projectWithDueDates = {
      ...mockProject,
      columns: [
        {
          ...mockProject.columns[0],
          cards: calendarCards,
        },
      ],
    };
    renderWithProviders(
      <CalendarView
        project={projectWithDueDates}
        onCardClick={vi.fn()}
        searchQuery="OPM-42"
        priorityFilter="ALL"
      />
    );
    expect(screen.getByText("Implement auth")).toBeInTheDocument();
    expect(screen.queryByText("Refactor database")).not.toBeInTheDocument();
  });

  it("KanbanBoard filters cards by identifier using project key in columns", () => {
    renderWithProviders(<KanbanBoard project={mockProject} />);
    const searchInput = screen.getByPlaceholderText(/search/i);
    fireEvent.change(searchInput, { target: { value: "OPM-42" } });

    expect(screen.getByText("Implement auth")).toBeInTheDocument();
    expect(screen.queryByText("Refactor database")).not.toBeInTheDocument();
  });

  it("KanbanBoard reports correct matchingCardsCount when searching by identifier in list view", () => {
    renderWithProviders(<KanbanBoard project={mockProject} />);
    const listViewBtn = screen.getByRole("button", { name: /list/i });
    fireEvent.click(listViewBtn);

    const searchInput = screen.getByPlaceholderText(/search/i);
    fireEvent.change(searchInput, { target: { value: "OPM-42" } });

    expect(screen.getByText(/1 matching card/i)).toBeInTheDocument();
  });
});

describe("Deep linking and Copy link in modal (#270)", () => {
  it("opens the detail modal on load when initialCardParam is provided", () => {
    renderWithProviders(<KanbanBoard project={mockProject} initialCardParam="OPM-42" />);

    // Detail modal header should display the card identifier and title
    expect(screen.getByText("OPM-42")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Implement auth")).toBeInTheDocument();

    // Copy link button should be present in modal
    const copyLinkBtn = screen.getByRole("button", { name: /copy card link/i });
    expect(copyLinkBtn).toBeInTheDocument();
  });

  it("copies direct card URL to clipboard when Copy link button is clicked", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextMock,
      },
    });

    renderWithProviders(<KanbanBoard project={mockProject} initialCardParam="OPM-42" />);

    const copyLinkBtn = screen.getByRole("button", { name: /copy card link/i });
    fireEvent.click(copyLinkBtn);

    expect(writeTextMock).toHaveBeenCalledWith("http://localhost:3000/projects/p1?card=OPM-42");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /link copied/i })).toBeInTheDocument();
    });
  });

  it("opens archived card in modal when provided via initialCard", () => {
    const archivedCard = {
      id: "card-archived",
      title: "Archived ticket",
      description: "Old work",
      number: 99,
      isArchived: true,
      priority: "LOW",
      projectId: "p1",
      columnId: "col-1",
      project: { id: "p1", key: "OPM", name: "My Project" },
      labels: [],
      assignees: [],
      comments: [],
      activities: [],
      links: [],
      attachments: [],
      outgoingRelations: [],
      incomingRelations: [],
    };

    renderWithProviders(
      <KanbanBoard project={mockProject} initialCardParam="OPM-99" initialCard={archivedCard} />
    );

    expect(screen.getByDisplayValue("Archived ticket")).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /restore card/i })).toBeInTheDocument();
  });

  it("stays closed when restoring an archived card from a deep link and board re-renders", async () => {
    const previousUrl = window.location.pathname + window.location.search;
    window.history.replaceState({}, "", "/projects/p1?card=OPM-99");
    mockUnarchiveCard.mockResolvedValue({ success: true });

    try {
      const archivedCard = {
        id: "card-archived",
        title: "Archived ticket",
        description: "Old work",
        number: 99,
        isArchived: true,
        priority: "LOW",
        projectId: "p1",
        columnId: "col-1",
        project: { id: "p1", key: "OPM", name: "My Project" },
        labels: [],
        assignees: [],
        comments: [],
        activities: [],
        links: [],
        attachments: [],
        outgoingRelations: [],
        incomingRelations: [],
      };

      const { rerender } = renderWithProviders(
        <KanbanBoard project={mockProject} initialCardParam="OPM-99" initialCard={archivedCard} />
      );

      expect(screen.getByDisplayValue("Archived ticket")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /restore card/i }));

      await waitFor(() => {
        expect(mockUnarchiveCard).toHaveBeenCalledWith("card-archived");
        expect(screen.queryByDisplayValue("Archived ticket")).not.toBeInTheDocument();
      });

      expect(window.location.search).toBe("");

      // Simulate Next.js Server Action revalidation re-rendering with the restored card
      // now active in project.columns while stale initialCardParam is still present
      const restoredCard = { ...archivedCard, isArchived: false };
      const refreshedProject = {
        ...mockProject,
        columns: [
          {
            ...mockProject.columns[0],
            cards: [...mockProject.columns[0].cards, restoredCard],
          },
        ],
      };

      rerender(
        <ThemeProvider>
          <LanguageProvider>
            <KanbanBoard project={refreshedProject} initialCardParam="OPM-99" initialCard={restoredCard} />
          </LanguageProvider>
        </ThemeProvider>
      );

      expect(screen.queryByDisplayValue("Archived ticket")).not.toBeInTheDocument();
    } finally {
      window.history.replaceState({}, "", previousUrl);
    }
  });

  it("stays closed when archiving a card opened by clicking and revalidation returns the archived card", async () => {
    const previousUrl = window.location.pathname + window.location.search;
    window.history.replaceState({}, "", "/projects/p1");
    mockArchiveCard.mockResolvedValue({ success: true });
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    try {
      const { rerender } = renderWithProviders(<KanbanBoard project={mockProject} />);

      // Open card by clicking it on the board (not via deep link)
      fireEvent.click(screen.getByText("Implement auth"));
      expect(await screen.findByDisplayValue("Implement auth")).toBeInTheDocument();
      expect(window.location.search).toBe("?card=OPM-42");

      // Archive the card from the modal
      fireEvent.click(screen.getByRole("button", { name: /archive task card/i }));

      await waitFor(() => {
        expect(mockArchiveCard).toHaveBeenCalledWith("card-1");
        expect(screen.queryByDisplayValue("Implement auth")).not.toBeInTheDocument();
      });
      expect(window.location.search).toBe("");

      // Simulate Next.js Server Action revalidation that ran while ?card=OPM-42 was still in the URL
      const archivedCard = { ...mockCards[0], isArchived: true, project: { id: "p1", key: "OPM", name: "My Project" } };
      const refreshedProject = {
        ...mockProject,
        columns: [
          {
            ...mockProject.columns[0],
            cards: [mockCards[1]],
          },
        ],
      };

      rerender(
        <ThemeProvider>
          <LanguageProvider>
            <KanbanBoard project={refreshedProject} initialCardParam="OPM-42" initialCard={archivedCard} />
          </LanguageProvider>
        </ThemeProvider>
      );

      expect(screen.queryByDisplayValue("Implement auth")).not.toBeInTheDocument();
    } finally {
      confirmSpy.mockRestore();
      window.history.replaceState({}, "", previousUrl);
    }
  });

  it("falls back to execCommand('copy') when navigator.clipboard is unavailable and does not falsely report success on failure", async () => {
    const originalClipboard = navigator.clipboard;
    const originalExecCommand = document.execCommand;
    try {
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });

      // 1. execCommand fails -> must NOT report "Link copied!", must surface URL in alert
      document.execCommand = vi.fn().mockReturnValue(false);
      const { unmount } = renderWithProviders(<KanbanBoard project={mockProject} initialCardParam="OPM-42" />);
      fireEvent.click(screen.getByRole("button", { name: /copy card link/i }));

      expect(await screen.findByRole("alert")).toHaveTextContent("http://localhost:3000/projects/p1?card=OPM-42");
      expect(screen.queryByRole("button", { name: /link copied/i })).not.toBeInTheDocument();
      unmount();

      // 2. execCommand succeeds -> reports "Link copied!"
      document.execCommand = vi.fn().mockReturnValue(true);
      renderWithProviders(<KanbanBoard project={mockProject} initialCardParam="OPM-42" />);
      fireEvent.click(screen.getByRole("button", { name: /copy card link/i }));

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /link copied/i })).toBeInTheDocument();
      });
    } finally {
      Object.defineProperty(navigator, "clipboard", { value: originalClipboard, configurable: true });
      document.execCommand = originalExecCommand;
    }
  });

  it("shows a dismissible not-found notice when initialCardParam does not match any card", () => {
    const previousUrl = window.location.pathname + window.location.search;
    window.history.replaceState({}, "", "/projects/p1?card=OPM-9999");
    try {
      renderWithProviders(<KanbanBoard project={mockProject} initialCardParam="OPM-9999" initialCard={null} />);

      const notice = screen.getByRole("status");
      expect(notice).toHaveTextContent('Card "OPM-9999" was not found in this project.');

      fireEvent.click(screen.getByRole("button", { name: /close/i }));
      expect(screen.queryByText(/OPM-9999/)).not.toBeInTheDocument();
      expect(window.location.search).toBe("");
    } finally {
      window.history.replaceState({}, "", previousUrl);
    }
  });

  it("loads an archived parent card via getCardByProjectAndParam when clicked from an active subtask", async () => {
    const previousUrl = window.location.pathname + window.location.search;
    window.history.replaceState({}, "", "/projects/p1");
    const archivedParent = {
      id: "card-parent-arch",
      title: "Archived Parent Epic",
      description: "Archived parent",
      number: 88,
      isArchived: true,
      priority: "MEDIUM",
      projectId: "p1",
      columnId: "col-1",
      project: { id: "p1", key: "OPM", name: "My Project" },
      labels: [],
      assignees: [],
      comments: [],
      activities: [],
      links: [],
      attachments: [],
      outgoingRelations: [],
      incomingRelations: [],
      children: [],
    };
    mockGetCardByProjectAndParam.mockResolvedValueOnce({ success: true, data: archivedParent });

    try {
      const subtask = {
        ...mockCards[0],
        parentId: "card-parent-arch",
        parent: { id: "card-parent-arch", number: 88, title: "Archived Parent Epic" },
      };
      const projectWithSubtask = {
        ...mockProject,
        columns: [{ ...mockProject.columns[0], cards: [subtask] }],
      };

      renderWithProviders(<KanbanBoard project={projectWithSubtask} initialCardParam="OPM-42" />);

      const parentLink = await screen.findByRole("button", { name: /#88 Archived Parent Epic/i });
      fireEvent.click(parentLink);

      await waitFor(() => {
        expect(mockGetCardByProjectAndParam).toHaveBeenCalledWith("p1", "card-parent-arch");
        expect(screen.getByDisplayValue("Archived Parent Epic")).toBeInTheDocument();
      });
      expect(window.location.search).toBe("?card=OPM-88");
    } finally {
      window.history.replaceState({}, "", previousUrl);
    }
  });

  it("ignores stale off-board card fetch when user clicks a local card before it resolves", async () => {
    const previousUrl = window.location.pathname + window.location.search;
    window.history.replaceState({}, "", "/projects/p1");
    let resolveSlowFetch!: (val: { success: boolean; data: any }) => void;
    mockGetCardByProjectAndParam.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSlowFetch = resolve;
        })
    );

    const archivedParent = {
      id: "card-parent-slow",
      title: "Slow Archived Parent",
      description: "",
      number: 77,
      isArchived: true,
      priority: "LOW",
      projectId: "p1",
      columnId: "col-1",
      project: { id: "p1", key: "OPM", name: "My Project" },
      labels: [],
      assignees: [],
      comments: [],
      activities: [],
      links: [],
      attachments: [],
      outgoingRelations: [],
      incomingRelations: [],
      children: [],
    };

    try {
      const subtask = {
        ...mockCards[0],
        parentId: "card-parent-slow",
        parent: { id: "card-parent-slow", number: 77, title: "Slow Archived Parent" },
      };
      const projectWithSubtask = {
        ...mockProject,
        columns: [{ ...mockProject.columns[0], cards: [subtask, mockCards[1]] }],
      };

      renderWithProviders(<KanbanBoard project={projectWithSubtask} initialCardParam="OPM-42" />);

      // Trigger slow off-board parent fetch
      const parentLink = await screen.findByRole("button", { name: /#77 Slow Archived Parent/i });
      fireEvent.click(parentLink);

      // Before it resolves, close modal and open another local board card
      fireEvent.click(screen.getByRole("button", { name: /close/i }));
      fireEvent.click(screen.getByText("Refactor database"));
      expect(await screen.findByDisplayValue("Refactor database")).toBeInTheDocument();
      expect(window.location.search).toBe("?card=OPM-101");

      // Now resolve the stale off-board request
      resolveSlowFetch({ success: true, data: archivedParent });
      await Promise.resolve();

      // Modal and URL must stay on Refactor database (OPM-101), not be hijacked by Slow Archived Parent
      expect(screen.getByDisplayValue("Refactor database")).toBeInTheDocument();
      expect(screen.queryByDisplayValue("Slow Archived Parent")).not.toBeInTheDocument();
      expect(window.location.search).toBe("?card=OPM-101");
    } finally {
      window.history.replaceState({}, "", previousUrl);
    }
  });

  it("handles rejected off-board card fetch without overwriting URL", async () => {
    const previousUrl = window.location.pathname + window.location.search;
    window.history.replaceState({}, "", "/projects/p1?card=OPM-42");
    mockGetCardByProjectAndParam.mockRejectedValueOnce(new Error("Network failure"));

    try {
      const subtask = {
        ...mockCards[0],
        parentId: "card-parent-err",
        parent: { id: "card-parent-err", number: 66, title: "Broken Parent" },
      };
      const projectWithSubtask = {
        ...mockProject,
        columns: [{ ...mockProject.columns[0], cards: [subtask] }],
      };

      renderWithProviders(<KanbanBoard project={projectWithSubtask} initialCardParam="OPM-42" />);

      const parentLink = await screen.findByRole("button", { name: /#66 Broken Parent/i });
      fireEvent.click(parentLink);

      const notice = await screen.findByText('Card "card-parent-err" was not found in this project.');
      expect(notice).toBeInTheDocument();
      expect(window.location.search).toBe("?card=OPM-42");
    } finally {
      window.history.replaceState({}, "", previousUrl);
    }
  });
});
