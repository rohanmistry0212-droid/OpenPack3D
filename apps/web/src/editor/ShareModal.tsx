import { Check, Copy, Link2 } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Button, Field, Modal, Select, TextInput, Toggle } from "../components/ui";
import { useSession } from "../lib/auth";
import { createShare } from "../lib/share";
import { useEditor } from "../lib/store";

export function ShareModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const name = useEditor((s) => s.doc.name);
  const session = useSession();
  const [password, setPassword] = useState("");
  const [usePassword, setUsePassword] = useState(false);
  const [expiry, setExpiry] = useState("never");
  const [allowDownload, setAllowDownload] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; slug: string } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setResult(null);
      setQr(null);
    }
  }, [open]);
  useEffect(() => {
    if (result) void QRCode.toDataURL(result.url, { margin: 1, width: 240 }).then(setQr);
  }, [result]);

  const copy = async (text: string, key: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  };

  const publish = async () => {
    if (usePassword && password.length < 4)
      return toast.error("Use a password of at least 4 characters.");
    setBusy(true);
    try {
      const r = await createShare({
        title: name,
        password: usePassword ? password : undefined,
        expiresInDays: expiry === "never" ? null : Number(expiry),
        allowDownload,
      });
      setResult(r);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const embed = result
    ? `<iframe src="${window.location.origin}/embed/${result.slug}" width="640" height="480" style="border:0;border-radius:12px" allow="xr-spatial-tracking; fullscreen" loading="lazy" title="${name.replace(/"/g, "&quot;")} – 3D"></iframe>`
    : "";

  return (
    <Modal open={open} onClose={onClose} title="Share 3D mockup">
      {!session.data ? (
        <div className="space-y-3 text-sm text-slate-600">
          <p>
            Share links are hosted on your OpenPack3D server, so you need an account on it. Signing
            up is free.
          </p>
          <div className="flex gap-2">
            <Link
              to="/login?next=back"
              className="inline-flex h-9 items-center rounded-lg bg-brand-600 px-3.5 text-sm font-medium text-white"
            >
              Sign in
            </Link>
            <Link
              to="/signup"
              className="inline-flex h-9 items-center rounded-lg border border-slate-200 px-3.5 text-sm font-medium"
            >
              Create account
            </Link>
          </div>
          <p className="text-xs text-slate-500">
            Images, videos and 3D files can be downloaded from the Export tab without an account.
          </p>
        </div>
      ) : result ? (
        <div className="space-y-4">
          <div className="flex items-start gap-4">
            {qr && (
              <img
                src={qr}
                alt="QR code for the share link"
                className="h-28 w-28 rounded-lg border border-slate-100"
              />
            )}
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-sm text-slate-600">
                Anyone with the link can rotate, fold and view the pack in AR on their phone.
              </p>
              <div className="flex gap-2">
                <TextInput
                  readOnly
                  value={result.url}
                  onFocus={(e) => e.target.select()}
                  aria-label="Share link"
                />
                <Button
                  onClick={() => copy(result.url, "url")}
                  icon={copied === "url" ? <Check size={14} /> : <Copy size={14} />}
                >
                  Copy
                </Button>
              </div>
              <a
                href={result.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-700"
              >
                <Link2 size={12} /> Open viewer
              </a>
            </div>
          </div>
          <Field label="Embed on a website">
            <textarea
              readOnly
              value={embed}
              className="h-20 w-full rounded-md border border-slate-200 p-2 font-mono text-[11px]"
              onFocus={(e) => e.target.select()}
            />
          </Field>
          <Button
            size="sm"
            onClick={() => copy(embed, "embed")}
            icon={copied === "embed" ? <Check size={13} /> : <Copy size={13} />}
          >
            Copy embed code
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Publishes a read-only snapshot of the current design. Later edits are not shown until
            you share again.
          </p>
          <Toggle label="Protect with a password" checked={usePassword} onChange={setUsePassword} />
          {usePassword && (
            <TextInput
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
            />
          )}
          <Field label="Link expires">
            <Select
              value={expiry}
              onChange={setExpiry}
              options={[
                { value: "never", label: "Never" },
                { value: "1", label: "After 1 day" },
                { value: "7", label: "After 7 days" },
                { value: "30", label: "After 30 days" },
              ]}
            />
          </Field>
          <Toggle
            label="Allow viewers to download the 3D model"
            checked={allowDownload}
            onChange={setAllowDownload}
          />
          <Button variant="primary" className="w-full" disabled={busy} onClick={publish}>
            {busy ? "Publishing…" : "Create share link"}
          </Button>
        </div>
      )}
    </Modal>
  );
}
