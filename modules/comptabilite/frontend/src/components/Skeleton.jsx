export function SkeletonLine({ width = '100%', height = '16px' }) {
  return <div className="skeleton skeleton-line" style={{ width, height }} />;
}

export function SkeletonTable({ rows = 5 }) {
  return (
    <div className="table-container">
      <table>
        <thead>
          <tr>
            <th>Chargement...</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }).map((_, i) => (
            <tr key={i}>
              <td><div className="skeleton skeleton-line" /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SkeletonKPI() {
  return <div className="skeleton skeleton-card" />;
}

export default function Skeleton({ type = 'line', rows = 5 }) {
  if (type === 'table') return <SkeletonTable rows={rows} />;
  if (type === 'kpi') return <SkeletonKPI />;
  return <SkeletonLine />;
}
