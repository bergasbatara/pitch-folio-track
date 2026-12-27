import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { request } from "@/features/workspace/api";
import { Analysis } from "./Analysis";

vi.mock("@/features/workspace/api", () => ({ request: vi.fn() }));

it("updates the custom projection while preserving the baseline", async () => {
  vi.mocked(request).mockResolvedValueOnce(
    [10, 11, 12].map((month) => ({
      month: "2025-" + month,
      active: true,
      revenue: 100,
      expense: 60,
      profit: 40,
      cash: 0,
    })),
  );
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <Analysis id="company" mode="forecast" />
    </QueryClientProvider>,
  );
  const input = await screen.findByLabelText(/Pertumbuhan pendapatan/);
  fireEvent.change(input, { target: { value: "10" } });
  expect(screen.getAllByText("Dasar")).toHaveLength(6);
  expect(screen.getAllByText("Rp 110")).toHaveLength(1);
  fireEvent.change(input, { target: { value: "101" } });
  expect(screen.getByRole("alert")).toHaveTextContent("100");
  expect(screen.queryByText("Rp 110")).toBeNull();
});
