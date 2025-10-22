import React, { useMemo } from "react";
import { BarChart, ChartsLegend } from "@mui/x-charts";

const colors = ["blue", "green", "orange", "purple", "red"];

export default function ActivityGraph({ data, selectedFields }) {
  const aggregatedData = useMemo(() => {
    if (!data || data.length === 0 || !selectedFields || selectedFields.length === 0) return [];
    
    const dates = [...new Set(data.map((item) => (item.date || item.created).slice(0, 10)))].sort();

    return dates.map((date) => {
      const counts = {};
      selectedFields.forEach((field) => {
        counts[field] = data.filter(
          (item) =>
            (item.date || item.created).slice(0, 10) === date &&
            ((item.type === "changelog" && item.field === field) ||
              (item.type === "comment" && field === "Comment") ||
              (item.type === "attachment" && item.filename === field))
        ).length;
      });
      return { date, ...counts };
    });
  }, [data, selectedFields]);

  const series = selectedFields.map((field, idx) => ({
    dataKey: field,
    label: field,
    color: colors[idx % colors.length],
  }));

  // Click handler function
  const handleItemClick = (event, context) => {
    // context contains seriesKey (field), datum (data row with date and counts), index etc.
    alert(`Clicked on field: ${context.seriesKey}\nDate: ${context.datum.date}\nCount: ${context.datum[context.seriesKey]}`);
  };

  return (
    <div style={{ width: "100%", height: 400 }}>
      <BarChart
        dataset={aggregatedData}
        xAxis={[{ dataKey: "date", scaleType: "band", tickLabelStyle: { fontSize: 12, color: "#666" } }]}
        yAxis={[{ scaleType: "linear", tickLabelStyle: { fontSize: 12, color: "#666" } }]}
        series={series}
        borderRadius={6}
        barLabel="value"
        margin={{ top: 30, right: 40, bottom: 40, left: 60 }}
        onItemClick={handleItemClick} // Add click handler here
      />
      <ChartsLegend series={series} />
    </div>
  );
}
