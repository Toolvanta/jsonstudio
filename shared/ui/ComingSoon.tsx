import type { SiteConfig } from "#shared/seo";

/** Shown instead of the page content on a live site that has no finished tool yet. */
export function ComingSoon({ site }: { site: SiteConfig }) {
  return (
    <section className="tk-wrap tk-soon">
      <p className="tk-soon-badge">Coming soon</p>
      <h1>{site.name}</h1>
      <p className="tk-soon-lead">
        {site.tagline} We are building it right now. Every tool will run in your browser, so your files never leave your
        device.
      </p>
      <h2>What is planned</h2>
      <ul className="tk-soon-list">
        {site.tools.map((t) => (
          <li key={t.slug}>{t.name}</li>
        ))}
      </ul>
    </section>
  );
}
