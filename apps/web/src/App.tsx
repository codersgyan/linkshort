import { useState, type FormEvent } from "react";

type Theme = "light" | "dark";

interface LinkEntry {
  code: string;
  short: string;
  original: string;
  expiresAt?: string;
}

type ExpiryChoice = "never" | "1h" | "1d" | "7d" | "30d" | "custom";

const HOUR_MS = 3_600_000;
const PRESET_MS = { "1h": HOUR_MS, "1d": 24 * HOUR_MS, "7d": 7 * 24 * HOUR_MS, "30d": 30 * 24 * HOUR_MS };

/** ISO 8601 in the browser's timezone, e.g. 2026-06-02T05:30:00.000+05:30. */
function toLocalIsoWithOffset(date: Date): string {
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  const offset = -date.getTimezoneOffset();
  const sign = offset < 0 ? "-" : "+";
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}` +
    `${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
  );
}

/** The expiresAt to send, or null for no expiry. Presets are measured from now. */
function resolveExpiry(choice: ExpiryChoice, custom: string): string | null {
  if (choice === "never") return null;
  if (choice !== "custom") return toLocalIsoWithOffset(new Date(Date.now() + PRESET_MS[choice]));
  const date = new Date(custom);
  // An empty or invalid value is sent as is so that the server rejects it.
  return Number.isNaN(date.getTime()) ? custom : toLocalIsoWithOffset(date);
}

interface ExpiryPickerProps {
  choice: ExpiryChoice;
  custom: string;
  onChoiceChange: (choice: ExpiryChoice) => void;
  onCustomChange: (custom: string) => void;
}

function ExpiryPicker({ choice, custom, onChoiceChange, onCustomChange }: ExpiryPickerProps) {
  return (
    <>
      <label className="expiry-label">
        Expires
        <select className="expiry-select" value={choice} onChange={(e) => onChoiceChange(e.target.value as ExpiryChoice)}>
          <option value="never">Never</option>
          <option value="1h">1 hour</option>
          <option value="1d">1 day</option>
          <option value="7d">7 days</option>
          <option value="30d">30 days</option>
          <option value="custom">Custom…</option>
        </select>
      </label>
      {choice === "custom" && (
        <input
          type="datetime-local"
          className="expiry-select"
          aria-label="Expiry date and time"
          value={custom}
          onChange={(e) => onCustomChange(e.target.value)}
        />
      )}
    </>
  );
}

function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const next: Theme = theme === "dark" ? "light" : "dark";

  function toggle() {
    document.documentElement.dataset.theme = next;
    localStorage.setItem("theme", next);
    setTheme(next);
  }

  return (
    <button type="button" className="theme-toggle" onClick={toggle} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}>
      <span className={`icon icon-${next}`} aria-hidden="true" />
    </button>
  );
}

export default function App() {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [expiryChoice, setExpiryChoice] = useState<ExpiryChoice>("never");
  const [customExpiry, setCustomExpiry] = useState("");
  const [loading, setLoading] = useState(false);
  const [links, setLinks] = useState<LinkEntry[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editChoice, setEditChoice] = useState<ExpiryChoice>("never");
  const [editCustom, setEditCustom] = useState("");
  const [rowError, setRowError] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setCopiedCode(null);

    try {
      const expiresAt = resolveExpiry(expiryChoice, customExpiry);
      const res = await fetch("/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim(), ...(expiresAt !== null && { expiresAt }) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status}).`);
      const short = `${window.location.origin}/${data.code}`;
      setLinks((prev) => [{ code: data.code, short, original: url.trim(), expiresAt: data.expiresAt }, ...prev]);
      setUrl("");
      setExpiryChoice("never");
      setCustomExpiry("");
    } catch (err) {
      setError(err instanceof TypeError ? "Could not reach the server." : (err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  function startEditing(code: string) {
    setEditingCode(code);
    setEditChoice("never");
    setEditCustom("");
    setRowError("");
  }

  async function handleSaveExpiry(code: string) {
    setSaving(true);
    setRowError("");

    try {
      const res = await fetch(`/links/${encodeURIComponent(code)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expiresAt: resolveExpiry(editChoice, editCustom) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status}).`);
      setLinks((prev) => prev.map((link) => (link.code === code ? { ...link, expiresAt: data.expiresAt } : link)));
      setEditingCode(null);
    } catch (err) {
      setRowError(err instanceof TypeError ? "Could not reach the server." : (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleCopy(entry: LinkEntry) {
    try {
      await navigator.clipboard.writeText(entry.short);
      setCopiedCode(entry.code);
    } catch {
      setError("Could not copy to the clipboard.");
    }
  }

  return (
    <div className="page">
      <header className="header">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true">L</span>
          LinkShort
        </span>
        <ThemeToggle />
      </header>

      <main className="main">
        <section className="card">
          <p className="card-heading">Shorten a URL</p>
          <form className="form" onSubmit={handleSubmit} noValidate>
            <div className="field">
              <input
                id="url"
                className="input"
                type="url"
                placeholder="https://example.com/a/very/long/path"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "form-error" : undefined}
                required
              />
              <button type="submit" className="button" disabled={loading}>
                {loading ? "Shortening…" : "Shorten"}
              </button>
            </div>
            <div className="expiry-editor">
              <ExpiryPicker
                choice={expiryChoice}
                custom={customExpiry}
                onChoiceChange={setExpiryChoice}
                onCustomChange={setCustomExpiry}
              />
            </div>
          </form>

          {error && <p id="form-error" className="error" role="alert">{error}</p>}
        </section>

        <section className="links-section" aria-live="polite">
          <div className="divider">
            <span className="divider-label">
              {links.length === 0 ? "no links shortened yet" : "recent links"}
            </span>
          </div>

          {links.length > 0 && <ul className="links-list">
              {links.map((entry) => (
                <li key={entry.code} className="link-row">
                  <div className="link-info">
                    <code className="short-url">{entry.short}</code>
                    <span className="original-url">{entry.original}</span>
                    <span className="expiry-label">
                      {entry.expiresAt ? `Expires ${new Date(entry.expiresAt).toLocaleString()}` : "No expiry"}
                    </span>
                  </div>
                  <div className="actions">
                    <button type="button" className="button secondary" onClick={() => handleCopy(entry)}>
                      {copiedCode === entry.code ? "Copied" : "Copy"}
                    </button>
                    <a className="button secondary" href={entry.short} target="_blank" rel="noreferrer">
                      Open
                    </a>
                    <button type="button" className="button secondary" onClick={() => startEditing(entry.code)} disabled={saving}>
                      Edit expiry
                    </button>
                  </div>
                  {editingCode === entry.code && (
                    <div className="expiry-editor">
                      <ExpiryPicker
                        choice={editChoice}
                        custom={editCustom}
                        onChoiceChange={setEditChoice}
                        onCustomChange={setEditCustom}
                      />
                      <button type="button" className="button" onClick={() => handleSaveExpiry(entry.code)} disabled={saving}>
                        Save
                      </button>
                      <button type="button" className="button secondary" onClick={() => setEditingCode(null)} disabled={saving}>
                        Cancel
                      </button>
                      {rowError && <p className="error row-error" role="alert">{rowError}</p>}
                    </div>
                  )}
                </li>
              ))}
            </ul>}
        </section>
      </main>

      <footer className="footer">
        <span className="status-dot" aria-hidden="true" />
        Running locally · links reset on server restart
      </footer>
    </div>
  );
}
