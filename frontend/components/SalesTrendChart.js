"use client";

import React, { useMemo } from "react";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
} from "chart.js";
import { Bar } from "react-chartjs-2";

// Register Chart.js modules once outside the component
ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend
);

export default function SalesTrendChart({ sales = [] }) {
  // Memoize chart data so it stays stable across re-renders
  const chartData = useMemo(() => {
    const totalsByDate = new Map();

    for (const row of sales) {
      const amount =
        typeof row.total_amount === "number"
          ? row.total_amount
          : Number(row.quantity) * Number(row.unit_price);
      const current = totalsByDate.get(row.sale_date) ?? 0;
      totalsByDate.set(row.sale_date, current + amount);
    }

    const sortedDates = Array.from(totalsByDate.keys()).sort();
    const values = sortedDates.map((d) => totalsByDate.get(d) ?? 0);

    return {
      labels: sortedDates,
      datasets: [
        {
          label: "Daily Sales (RWF)",
          data: values,
          backgroundColor: "#5b8def",
          borderRadius: 6,
        },
      ],
    };
  }, [sales]);

  // Memoize chart options with fixed container height
  const chartOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: {
        duration: 250,
      },
      plugins: {
        legend: {
          position: "top",
        },
      },
      scales: {
        y: {
          beginAtZero: true,
        },
      },
    }),
    []
  );

  if (sales.length === 0) {
    return <p className="text-sm text-gray-500">No sales data yet.</p>;
  }

  return (
    <div className="h-64 w-full">
      <Bar
        key={chartData.labels.join("|")}
        data={chartData}
        options={chartOptions}
      />
    </div>
  );
}