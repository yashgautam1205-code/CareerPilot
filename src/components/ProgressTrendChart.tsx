import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from 'recharts';

interface ProgressTrendPoint {
  day: string;
  assessmentScore: number | null;
  readiness: number | null;
}

export function ProgressTrendChart({ data }: { data: ProgressTrendPoint[] }) {
  return (
    <div className="chart-wrap">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 5, left: -25, bottom: 0 }}>
          <defs>
            <linearGradient id="progress-trend-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#9B8CFF" stopOpacity={0.28} />
              <stop offset="100%" stopColor="#9B8CFF" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#25283a" vertical={false} />
          <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: '#777d91', fontSize: 11 }} dy={10} />
          <Tooltip contentStyle={{ background: '#171a29', border: '1px solid #30334a', borderRadius: 12, color: '#fff' }} />
          <Area type="monotone" dataKey="assessmentScore" name="Assessment score" stroke="#A99AFF" strokeWidth={2.5} fill="url(#progress-trend-fill)" connectNulls />
          <Area type="monotone" dataKey="readiness" name="Career readiness" stroke="#7DC8F5" strokeWidth={2} fill="transparent" connectNulls />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
