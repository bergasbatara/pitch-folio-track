import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "./AuthContext";

const toastMock = vi.fn();

vi.mock("@/components/ui/use-toast", () => ({
  useToast: () => ({ toast: toastMock }),
}));

function Consumer() {
  const { user, isLoading, login, logout } = useAuth();
  return (
    <div>
      <div data-testid="loading">{String(isLoading)}</div>
      <div data-testid="user">{user?.email ?? "none"}</div>
      <button onClick={() => login("user@test.com", "Password123!")}>login</button>
      <button onClick={() => logout()}>logout</button>
    </div>
  );
}

describe("AuthContext", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    toastMock.mockReset();
  });

  it("loads the authenticated user on init", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "u1", email: "user@test.com", name: "User" }) });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <Consumer />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("loading").textContent).toBe("false"));
    expect(screen.getByTestId("user").textContent).toBe("user@test.com");
  });

  it("logs in and logs out", async () => {
    const fetchMock = vi.fn(async (url: string, options: RequestInit) => {
      const path = new URL(url).pathname;
      if (path.endsWith('/csrf')) return Response.json({ csrfToken: 'test-token' });
      if (options.method === 'POST') {
        expect(new Headers(options.headers).get('x-csrf-token')).toBe('test-token');
      }
      if (path.endsWith('/login')) return Response.json({ user: { id: 'u1', email: 'user@test.com', name: 'User' } });
      if (path.endsWith('/logout')) return Response.json({ success: true });
      return Response.json({message: 'Unauthorized'}, {status: 401});
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <Consumer />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("loading").textContent).toBe("false"));
    expect(screen.getByTestId("user").textContent).toBe("none");

    await act(async () => {
      screen.getByText("login").click();
    });

    await waitFor(() => expect(screen.getByTestId("user").textContent).toBe("user@test.com"));

    await act(async () => {
      screen.getByText("logout").click();
    });

    expect(screen.getByTestId("user").textContent).toBe("none");
    await waitFor(() => expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname.split('/').pop()))
      .toEqual(['csrf', 'me', 'csrf', 'refresh', 'csrf', 'login', 'csrf', 'logout']));
  });
});
