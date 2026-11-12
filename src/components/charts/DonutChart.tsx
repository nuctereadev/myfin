"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { PieChart as PieIcon } from "lucide-react";
import type { CategorySlice } from "@/lib/finance";
import { fa } from "@/lib/format";
import { currencyLabel, formatMoney, type Currency } from "@/lib/currency";

export function DonutChart({
  slices,
  total,
  currency,
  title,
  emptyDescription,
}: {
  slices: CategorySlice[];
  total: number;
  currency: Currency;
  title: string;
  emptyDescription: string;
}) {
  const top = slices.slice(0, 5);
  const rest = slices.slice(5);
  const data =
    rest.length > 0
      ? [
          ...top,
          {
            key: "rest",
            label: "سایر",
            color: "#9aa7c9",
            amount: rest.reduce((acc, item) => acc + item.amount, 0),
            percent: rest.reduce((acc, item) => acc + item.percent, 0),
          },
        ]
      : top;

  return (
    <article className="card donut-card">
      <h3>{title}</h3>
      {data.length === 0 ? (
        <div className="cv" style={{ height: 210 }}>
          <div className="chart-empty">
            <PieIcon />
            <b>داده‌ای برای دسته‌بندی نیست</b>
            <p>{emptyDescription}</p>
          </div>
        </div>
      ) : (
        <div className="dn">
          <div className="cv">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="amount"
                  nameKey="label"
                  innerRadius={54}
                  outerRadius={78}
                  paddingAngle={2}
                  stroke="none"
                >
                  {data.map((slice) => (
                    <Cell key={slice.key} fill={slice.color} />
                  ))}
                </Pie>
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
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="mid">
              <b>{formatMoney(total, currency)}</b>
              <small>{currencyLabel(currency)}</small>
            </div>
          </div>

          <ul className="lg">
            {data.map((slice) => (
              <li key={slice.key} style={{ ["--c" as string]: slice.color }}>
                <i style={{ background: slice.color }} />
                <span>{slice.label}</span>
                <b>{fa(slice.percent, 1)}٪</b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}
