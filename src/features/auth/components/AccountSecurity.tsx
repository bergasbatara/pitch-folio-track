import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { withCsrf } from "@/shared/lib/csrf";
import { useAuth } from "../contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

async function api(path: string, body?: object) {
  const res = await fetch(
    (import.meta.env.VITE_API_URL ?? "http://localhost:3000") + "/auth/" + path,
    withCsrf({
      credentials: "include",
      cache: "no-store",
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: JSON.stringify(body),
    }),
  );
  const data = await res.json();
  if (!res.ok) throw Error(String(data.message || "Permintaan gagal"));
  return data;
}
export function LoginHistory() {
  const { user } = useAuth();
  const history = useQuery<
    { id: string; createdAt: string; userAgent?: string }[]
  >({
    queryKey: ["login-history", user?.id],
    queryFn: () => api("history"),
    enabled: !!user?.id,
    retry: false,
    gcTime: 0,
  });
  if (history.error) return <p role="alert">Riwayat tidak dapat dimuat.</p>;
  if (!history.data) return <p>Memuat riwayat…</p>;
  if (!history.data.length) return <p>Belum ada login yang tercatat.</p>;
  return (
    <ol className="max-h-64 overflow-auto">
      {history.data.map((h) => (
        <li key={h.id} className="border-b py-2">
          <strong>{new Date(h.createdAt).toLocaleString("id-ID")}</strong>
          <p className="break-all text-xs">
            {h.userAgent || "Perangkat tidak diketahui"}
          </p>
        </li>
      ))}
    </ol>
  );
}
export function Deactivate() {
  const [open, setOpen] = useState(false),
    [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState("");
  const action = useMutation({
    mutationFn: () => api("deactivate", { password, confirmation }),
    onSuccess: () => window.location.replace("/login"),
  });
  if (!open)
    return (
      <Button variant="destructive" onClick={() => setOpen(true)}>
        Deaktifkan Akun
      </Button>
    );
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!action.isPending) action.mutate();
      }}
    >
      <p>
        Anda akan keluar dari semua perangkat dan kehilangan akses ke semua
        perusahaan. Data dan langganan tetap ada. Bila Anda satu-satunya
        pemilik, pengelolaan perusahaan dapat terhenti. Pengaktifan kembali
        memerlukan bantuan pengelola sistem.
      </p>
      <label className="block">
        Kata sandi saat ini
        <Input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <label className="block">
        Ketik NONAKTIF untuk melanjutkan
        <Input
          required
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
        />
      </label>
      {action.error && <p role="alert">{action.error.message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={action.isPending}
          onClick={() => {
            setOpen(false);
            setPassword("");
            setConfirmation("");
            action.reset();
          }}
        >
          Batal
        </Button>
        <Button
          variant="destructive"
          disabled={
            action.isPending || !password || confirmation !== "NONAKTIF"
          }
        >
          Konfirmasi deaktivasi
        </Button>
      </div>
    </form>
  );
}
