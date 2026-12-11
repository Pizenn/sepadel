export default function TournamentLoading() {
  return (
    <div className="route-skeleton" role="status" aria-live="polite" aria-label="Memuat turnamen">
      <span className="route-skeleton-kicker" />
      <span className="route-skeleton-title" />
      <span className="route-skeleton-copy" />
      <div className="route-skeleton-grid"><span /><span /><span /><span /></div>
    </div>
  );
}
