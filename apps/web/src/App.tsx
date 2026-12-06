import { useState, type FormEvent } from "react";

type Theme = "light" | "dark";

interface LinkEntry {
  code: string;
  short: string;
  original: string;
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
  const [loading, setLoading] = useState(false);
  const [links, setLinks] = useState<LinkEntry[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setCopiedCode(null);

    try {
      const res = await fetch("/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status}).`);
      const short = `${window.location.origin}/${data.code}`;
      setLinks((prev) => [{ code: data.code, short, original: url.trim() }, ...prev]);
      setUrl("");
    } catch (err) {
      setError(err instanceof TypeError ? "Could not reach the server." : (err as Error).message);
    } finally {
      setLoading(false);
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
                  </div>
                  <div className="actions">
                    <button type="button" className="button secondary" onClick={() => handleCopy(entry)}>
                      {copiedCode === entry.code ? "Copied" : "Copy"}
                    </button>
                    <a className="button secondary" href={entry.short} target="_blank" rel="noreferrer">
                      Open
                    </a>
                  </div>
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
