import React from 'react';

export default function PageSkeleton({ label = 'Loading page data' }) {
  return (
    <div className="page-loading-skeleton" role="status" aria-label={label}>
      <div className="page-skeleton-stats" aria-hidden="true">
        {[0, 1, 2, 3].map((item) => <span className="page-skeleton-stat" key={item} />)}
      </div>
      <div className="page-skeleton-panels" aria-hidden="true">
        {[0, 1].map((item) => (
          <div className="page-skeleton-panel" key={item}>
            <span className="page-skeleton-heading" />
            <span className="page-skeleton-line" />
            <span className="page-skeleton-line short" />
          </div>
        ))}
      </div>
    </div>
  );
}
