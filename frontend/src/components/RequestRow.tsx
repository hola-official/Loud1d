import type { RankedRequest } from '../api';

export function RequestRow({
  request, place, onOpen,
}: { request: RankedRequest; place: number; onOpen: () => void }) {
  return (
    <div className="row">
      <div className="place">{place}</div>
      <div>
        <h3>
          <a
            href={`#/request/${request.id}`}
            onClick={(e) => { e.preventDefault(); onOpen(); }}
            style={{ color: 'inherit', textDecoration: 'none' }}
          >
            {request.title}
          </a>
        </h3>
        <div className="meta">
          <span className={`pill ${request.status}`}>{request.status}</span>
          {request.isExample && <span className="pill example">example</span>}
          {request.claimedBy && <span>claimed by {request.claimedBy.slice(0, 12)}…</span>}
        </div>
      </div>
      <div className="numbers">
        <div className="locked">{request.lockedNoid} NOID</div>
        <div className="supporters">
          {request.supporters} {request.supporters === 1 ? 'supporter' : 'supporters'}
        </div>
        {/* Shown always, so a big supporter count cannot imply broad backing by itself. */}
        {request.supporters > 0 && (
          <div className="share" title="Share of the weight held by the largest single wallet">
            top wallet {request.topSupporterShare}
          </div>
        )}
      </div>
    </div>
  );
}
