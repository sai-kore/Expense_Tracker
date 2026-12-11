import React from 'react';

function Placeholder({ className = '' }) {
  return <span className={`page-skeleton-placeholder ${className}`} />;
}

export default function PageSkeleton({ label = 'Loading page data', variant = 'page' }) {
  if (variant === 'list') {
    return <div className="page-loading-skeleton page-loading-skeleton-list" role="status" aria-label={label}>
      <div className="page-skeleton-list" aria-hidden="true">
        {[0, 1, 2, 3, 4].map(item => <div className="page-skeleton-list-row" key={item}>
          <Placeholder className="list-icon" />
          <div className="page-skeleton-list-copy"><Placeholder className="list-title"/><Placeholder className="list-detail"/></div>
          <Placeholder className="list-value"/>
        </div>)}
      </div>
    </div>;
  }

  return <div className="page-loading-skeleton" role="status" aria-label={label}>
    <div className="page-skeleton-stats" aria-hidden="true">
      {[0, 1, 2, 3].map(item => <div className="page-skeleton-stat" key={item}>
        <div className="page-skeleton-stat-head"><Placeholder className="stat-icon"/><Placeholder className="stat-label"/></div>
        <Placeholder className="stat-value"/><Placeholder className="stat-detail"/>
      </div>)}
    </div>
    <div className="page-skeleton-panels" aria-hidden="true">
      <div className="page-skeleton-panel page-skeleton-chart">
        <Placeholder className="panel-heading"/><Placeholder className="panel-subheading"/>
        <div className="chart-shape"><Placeholder/><Placeholder/><Placeholder/><Placeholder/><Placeholder/></div>
        <div className="page-skeleton-chart-legend"><Placeholder/><Placeholder/><Placeholder/></div>
      </div>
      <div className="page-skeleton-panel page-skeleton-rows">
        <Placeholder className="panel-heading"/>
        {[0, 1, 2, 3].map(item => <div className="page-skeleton-list-row" key={item}>
          <Placeholder className="list-icon"/><div className="page-skeleton-list-copy"><Placeholder className="list-title"/><Placeholder className="list-detail"/></div><Placeholder className="list-value"/>
        </div>)}
      </div>
    </div>
  </div>;
}
