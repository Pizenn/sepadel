export default function ProtectedLoading() {
  return (
    <div className="route-skeleton" role="status" aria-live="polite" aria-label="Memuat halaman">
      <span className="route-skeleton-kicker" />
      <span className="route-skeleton-title" />
      <span className="route-skeleton-copy" />
      <div className="route-skeleton-grid"><span /><span /><span /></div>
    </div>
  );
}
