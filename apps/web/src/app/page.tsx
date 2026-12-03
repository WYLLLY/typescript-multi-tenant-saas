export default function FoundationPage() {
  return (
    <main className="foundation">
      <p className="eyebrow">WORKSPACE / LOCAL DEMO</p>
      <h1>A clear place for your team’s work.</h1>
      <p className="lede">
        Organization-isolated projects, tasks and conversations. The application foundation is being
        verified locally; this page does not represent a completed product.
      </p>
      <a className="primary-link" href="/api/v1/health/live">
        Check the BFF → API connection
      </a>
      <nav className="foundation-links" aria-label="Account access">
        <a href="/login">Sign in</a>
        <a href="/register">Create an account</a>
      </nav>
      <p className="note">Synthetic demonstration data. Stripe test mode only.</p>
    </main>
  );
}
