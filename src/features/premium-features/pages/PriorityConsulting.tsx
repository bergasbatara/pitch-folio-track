import { useState } from "react";
import { Operations, panel, field } from "@/features/operations/shared";
import { request } from "@/features/workspace/api";
import { Button } from "@/components/ui/button";
import { useMutation } from "@tanstack/react-query";

function Consultation({ id }: { id: string }) {
  const [question, setQuestion] = useState("");
  const send = useMutation({
    mutationFn: () =>
      request("/" + id + "/reports/consultation", "POST", {
        question: question.trim(),
      }),
    onSuccess: () => setQuestion(""),
  });
  return (
    <form
      className={panel}
      onSubmit={(e) => {
        e.preventDefault();
        if (!send.isPending) send.mutate();
      }}
    >
      <p>
        Tim konsultasi menerima pertanyaan, ID perusahaan dan alamat email akun
        Anda untuk membalas. Jangan sertakan kata sandi, data pribadi pelanggan
        atau detail rekening.
      </p>
      <label className="block">
        Pertanyaan Anda
        <textarea
          className={field}
          required
          minLength={12}
          maxLength={1500}
          rows={6}
          disabled={send.isPending}
          value={question}
          onChange={(e) => {
            send.reset();
            setQuestion(e.target.value);
          }}
        />
      </label>
      <Button disabled={send.isPending || question.trim().length < 12}>
        {send.isPending ? "Mengirim…" : "Kirim pertanyaan"}
      </Button>
      {send.error && <p role="alert">{send.error.message}</p>}
      {send.isSuccess && (
        <p role="status">
          Server email menerima pesan. Nantikan balasan melalui email akun Anda.
        </p>
      )}
    </form>
  );
}
export default function PriorityConsulting() {
  return (
    <Operations title="Konsultasi Prioritas">
      {(c) =>
        ["owner", "accountant"].includes(c.role ?? "") ? (
          <Consultation id={c.id} />
        ) : (
          <p>Hanya pemilik dan akuntan yang dapat mengirim pertanyaan.</p>
        )
      }
    </Operations>
  );
}
