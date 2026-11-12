"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3 } from "lucide-react";
import type { MonthSeriesPoint } from "@/lib/finance";
import { fa } from "@/lib/format";
import { currencyLabel, type Currency } from "@/lib/currency";

export function ReportChart({
  series,
  currency,
}: {
  series: MonthSeriesPoint[];
  currency: Currency;
}) {
  const hasData = series.some((point) => point.income > 0 || point.expense > 0);

  return (
    <article className="card">
      <div className="ch-h">
        <h3>مقایسه درآمد و هزینه ۱۲ ماه اخیر</h3>
      </div>
      <div className="cv tall">
        {hasData ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#eef1f9" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "#78839b", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                tick={{ fill: "#78839b", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={46}
                tickFormatter={(value: number) => fa(value / 1_000_000, 1)}
              />
              <Tooltip
                formatter={(value, name) => [
                  `${fa(Number(value))} ${currencyLabel(currency)}`,
                  name,
                ]}
                contentStyle={{
                  background: "#fff",
                  border: "1px solid #e5e9f5",
                  borderRadius: 12,
                  fontSize: 12,
                  direction: "rtl",
                }}
                cursor={{ fill: "rgba(37, 99, 235, 0.06)" }}
              />
              <Legend
                wrapperStyle={{ fontSize: 12, paddingTop: 6 }}
                iconType="circle"
                iconSize={8}
              />
              <Bar dataKey="income" name="درآمد" fill="#10B981" radius={[6, 6, 0, 0]} />
              <Bar dataKey="expense" name="هزینه" fill="#F05270" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="chart-empty">
            <BarChart3 />
            <b>گزارشی برای نمایش نیست</b>
            <p>پس از ثبت تراکنش‌ها، مقایسه ماهانه اینجا ساخته می‌شود.</p>
          </div>
        )}
      </div>
    </article>
  );
}
