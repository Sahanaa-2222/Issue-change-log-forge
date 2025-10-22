import { invoke } from "@forge/bridge";
import React, { useEffect, useState, useMemo, useRef } from "react";
import DynamicTable from "@atlaskit/dynamic-table";
import Button from "@atlaskit/button";
import TextField from "@atlaskit/textfield";
import Spinner from "@atlaskit/spinner";
import Banner from "@atlaskit/banner";
import Pagination from "@atlaskit/pagination";
import Avatar from "@atlaskit/avatar";
import Tabs, { Tab, TabList, TabPanel } from "@atlaskit/tabs";
import { DatePicker } from "@atlaskit/datetime-picker";
import Select, { components } from "@atlaskit/select";
import { Checkbox } from "@atlaskit/checkbox";
import ActivityTable from './ActivityTable';  // your existing table component
import ActivityGraph from './ActivityGraph';

import "@atlaskit/css-reset";
import Dashboard from "./Dashboard";


const blue = "#0747A6";
const blueHighlight = "#E5F2FF";
const border = "#D6E7F7";

const tableStyle = {
  background: "white",
  borderRadius: 6,
  border: `1px solid ${border}`,
  boxShadow: "0 2px 8px 0 rgba(7,71,166,0.10)",
};
const Option = (props) => (
  <components.Option {...props}>
    <Checkbox
      isChecked={props.isSelected}
      label={props.label}
      onChange={() => null} // Controlled by Select internally
    />
  </components.Option>
);

const useUserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function capWords(str) {
  return (str || "").replace(/\b\w/g, (c) => c.toUpperCase());
}

const ExpandableText = ({ children, maxLength = 140 }) => {
  const [expanded, setExpanded] = useState(false);
  if (!children) return "-";
  if (children.length <= maxLength) return <span>{children}</span>;
  return (
    <span>
      {expanded ? children : children.slice(0, maxLength) + "..."}
      <Button
        appearance="link"
        spacing="none"
        style={{ color: blue, fontWeight: 600, minWidth: "unset", marginLeft: 4, padding: 0 }}
        onClick={() => setExpanded((e) => !e)}
      >
        {expanded ? "Show less" : "Show more"}
      </Button>
    </span>
  );
};

const formatDate = (dateString, timeZone) => {
  if (!dateString) return "-";
  return new Date(dateString).toLocaleString(undefined, {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const getRelativeTime = (date) => {
  if (!date) return "";
  const targetDate = new Date(date);
  if (isNaN(targetDate.getTime())) return "";
  const now = new Date();
  const diffInMs = now - targetDate;
  const seconds = Math.floor(diffInMs / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (seconds < 60) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes !== 1 ? "s" : ""} ago`;
  if (hours < 24) return `${hours} hour${hours !== 1 ? "s" : ""} ago`;
  if (days < 30) return `${days} day${days !== 1 ? "s" : ""} ago`;
  return targetDate.toLocaleDateString();
};

const escapeCSV = (str) => `"${(str || "").replace(/"/g, '""')}"`;

const exportCSV = (data, timeZone) => {
  const headers = ["Author", "Field/Content", "From", "To", "Date"];
  const rows = data.map((row) =>
    [
      escapeCSV(row.author),
      escapeCSV(row.type === "changelog" ? capWords(row.field) : row.type === "comment" ? "Comment" : capWords(row.filename) || ""),
      escapeCSV(row.type === "changelog" ? row.from || "-" : "-"),
      escapeCSV(
        row.type === "changelog"
          ? row.to || "-"
          : row.type === "attachment"
          ? `${Math.round(row.size / 1024)}KB`
          : row.type === "comment"
          ? row.content
          : "-"
      ),
      escapeCSV(formatDate(row.date || row.created, timeZone)),
    ].join(",")
  );
  const csv = [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "changelog.csv";
  a.click();
};

const currentDev = "devSahanaa";

export default function App() {
  const [activeTab, setActiveTab] = useState(0);
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [filters, setFilters] = useState({
    author: [],
    field: [],
    from: "",
    to: "",
    date: "",
  });
  const [showGraph, setShowGraph] = React.useState(false);
  
  const [customDateFilter, setCustomDateFilter] = useState("");
   const [fromDate, setFromDate] = useState(null);
  const [toDate, setToDate] = useState(null);
  const userTimeZone = useUserTimeZone();
    // dropdown refs and open states
  const authorRef = useRef(null);
  const fieldRef = useRef(null);
  const [authorMenuOpen, setAuthorMenuOpen] = useState(false);
  const [fieldMenuOpen, setFieldMenuOpen] = useState(false);

  const hasActiveFilters =
    Object.values(filters).some((value) => (Array.isArray(value) ? value.length > 0 : value !== "")) || customDateFilter !== "";

  const filterOptions = useMemo(() => {
    const authors = [...new Set(data.map((d) => d.author).filter(Boolean))]
      .sort()
      .map((a) => ({ label: a, value: a }));
    const fieldsSet = new Set();
    data.forEach((item) => {
      if (item.type === "changelog" && item.field) fieldsSet.add(item.field);
      else if (item.type === "comment") fieldsSet.add("Comment");
      else if (item.type === "attachment" && item.filename) fieldsSet.add(item.filename);
    });
    const fields = [...fieldsSet].sort().map((f) => ({ label: capWords(f), value: f }));
    const dates = [
      { label: "Just now", value: "just_now" },
      { label: "Last 5 minutes", value: "5_minutes" },
      { label: "Last 2 hours", value: "2_hours" },
      { label: "Last 3 days", value: "3_days" },
      { label: "Last 1 week", value: "1_week" },
      { label: "Last 1 month", value: "1_month" },
      { label: "Custom", value: "custom" },
    ];
    return { authors, fields, dates };
  }, [data]);

const matchesDateFilter = (item) => {
  const itemDate = new Date(item.date || item.created);
  if (isNaN(itemDate)) return false;

  const now = new Date();
  const diffInMs = now - itemDate;

  if (filters.date && filters.date !== "custom") {
    switch (filters.date) {
      case "just_now": return diffInMs < 60 * 1000;
      case "5_minutes": return diffInMs < 5 * 60 * 1000;
      case "2_hours": return diffInMs < 2 * 60 * 60 * 1000;
      case "3_days": return diffInMs < 3 * 24 * 60 * 60 * 1000;
      case "1_week": return diffInMs < 7 * 24 * 60 * 60 * 1000;
      case "1_month": return diffInMs < 30 * 24 * 60 * 60 * 1000;
      default: return true;
    }
  } else if (filters.date === "custom") {
    if (!fromDate || !toDate) return false;
    const from = new Date(fromDate);
    const to = new Date(toDate);
    from.setHours(0, 0, 0, 0);
    to.setHours(23, 59, 59, 999);

    return itemDate >= from && itemDate <= to;
  }
  return true; // default allow
};

  const filteredData = useMemo(() => {
    return data.filter((item) => {
      if (filters.author.length && !filters.author.includes(item.author)) return false;
      if (filters.field.length) {
        if (item.type === "changelog" && !filters.field.includes(item.field)) return false;
        if (item.type === "comment" && !filters.field.includes("Comment")) return false;
        if (item.type === "attachment" && !filters.field.includes(item.filename)) return false;
      }
      if (filters.from && !(item.from || "").toLowerCase().includes(filters.from.toLowerCase())) return false;
      if (filters.to !== "") {
        if (item.type === "changelog" && !(item.to || "").toLowerCase().includes(filters.to.toLowerCase())) return false;
        if (item.type === "attachment" && !`${Math.round(item.size / 1024)}kb`.toLowerCase().includes(filters.to.toLowerCase())) return false;
        if (item.type === "comment" && !(item.content || "").toLowerCase().includes(filters.to.toLowerCase())) return false;
      }
      if (!matchesDateFilter(item, filters.date)) return false;
      return true;
    });
  }, [data, filters, customDateFilter, userTimeZone]);

  const sortedData = useMemo(() => [...filteredData].sort((a, b) => new Date(b.date || b.created) - new Date(a.date || a.created)), [filteredData]);

  const paginatedData = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return sortedData.slice(startIndex, startIndex + pageSize);
  }, [sortedData, currentPage, pageSize]);

const totalPages = Math.max(1, Math.ceil(sortedData.length / pageSize));


useEffect(() => {
  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke(currentDev, {
        filter: "all",
        filters,
        customDateFilter,
        fromDate,
        toDate,
      });

      if (result?.error) {
        setError(result.error);
        setData([]);
        return;
      }

      if (result && typeof result === "object") {
        const allActivities = [
          ...(result.changelog || []),
          ...(result.comments || []),
          ...(result.attachments || []),
        ];

        const seen = new Set();
        const uniqueActivities = allActivities.filter((item) => {
          let key = `${item.type}-${item.date || item.created}`;
          if (item.type === "changelog")
            key += `-${item.field || ""}-${item.from || ""}-${item.to || ""}`;
          else if (item.type === "attachment")
            key += `-${item.filename || ""}`;
          else if (item.type === "comment")
            key += `-${item.content || ""}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

        setData(uniqueActivities);
      } else {
        setData(result || []);
      }
    } catch (err) {
      setError(err.message || "Unknown error");
      setData([]);
    } finally {
      setLoading(false);
    }
  };

  fetchData();
}, [filters, customDateFilter, fromDate, toDate, pageSize]); // ✅ Added dependencies
useEffect(() => {
  const handleClickOutside = (event) => {
    if (
      authorRef.current &&
      !authorRef.current.contains(event.target)
    ) {
      setAuthorMenuOpen(false);
    }
    if (
      fieldRef.current &&
      !fieldRef.current.contains(event.target)
    ) {
      setFieldMenuOpen(false);
    }
  };

  document.addEventListener("mousedown", handleClickOutside);
  return () => {
    document.removeEventListener("mousedown", handleClickOutside);
  };
}, []);

  const handleManualRefresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke(currentDev, { filter: "all" });
      if (result?.error) {
        setError(result.error);
        setData([]);
        return;
      }
      if (result && typeof result === "object") {
        const allActivities = [...(result.changelog || []), ...(result.comments || []), ...(result.attachments || [])];
        const seen = new Set();
        const uniqueActivities = allActivities.filter((item) => {
          let key = `${item.type}-${item.date || item.created}`;
          if (item.type === "changelog") key += `-${item.field || ""}-${item.from || ""}-${item.to || ""}`;
          else if (item.type === "attachment") key += `-${item.filename || ""}`;
          else if (item.type === "comment") key += `-${item.content || ""}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        setData(uniqueActivities);
      } else {
        setData(result || []);
      }
    } catch (err) {
      setError(err.message || "Unknown error");
      setData([]);
    } finally {
      setLoading(false);
    }
  };

  const updateFilter = (column, value) => setFilters((prev) => ({ ...prev, [column]: value }));

  const clearFilters = () => {
    setFilters({ author: [], field: [], from: "", to: "", date: "" });
    setCustomDateFilter("");
  };

  if (error && error.includes("Access denied")) {
    return (
       <div style={{ padding: "16px", minWidth: 400 }}>
        <Banner appearance="error" icon="🔒">
          <strong>Access Restricted</strong>
          <p>{error}</p>
          <p style={{ fontSize: 14, marginTop: 8 }}>Contact your site admin to get access.</p>
        </Banner>
      </div>
    );
  }

  const rows = paginatedData.map((entry, index) => ({
    key: `row-${currentPage}-${index}`,
    cells: [
      {
        key: "author",
        content: (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Avatar appearance="circle" size="small" src={entry.authorAvatarUrl || undefined} name={entry.author || "Unknown"} />
            <span style={{ fontWeight: 500, color: blue }}>{entry.author || "-"}</span>
          </div>
        ),
      },
      {
        key: "field",
        content: (
          <div style={{ fontWeight: 500, color: "#263238" }}>
            {entry.type === "changelog" && capWords(entry.field || "-")}
            {entry.type === "comment" && "Comment"}
            {entry.type === "attachment" && capWords(entry.filename || "")}
          </div>
        ),
      },
      {
        key: "from",
        content: entry.type === "changelog" ? entry.from || "-" : "-",
      },
      {
        key: "to",
        content:
          entry.type === "changelog"
            ? entry.to || "-"
            : entry.type === "attachment"
            ? `${Math.round(entry.size / 1024)}KB`
            : entry.type === "comment"
            ? <ExpandableText>{entry.content || ""}</ExpandableText>
            : "-",
      },
      {
        key: "date",
        content: (
          <div>
            <div style={{ fontWeight: 500, color: blue }}>{formatDate(entry.date || entry.created, userTimeZone)}</div>
            <div style={{ fontSize: 12, color: "#6b778c", marginTop: 2 }}>{getRelativeTime(entry.date || entry.created)}</div>
          </div>
        ),
      },
    ],
  }));
  const RenderActivitiesTab = () => {
  return (
    <div style={{ padding: 18, background: "#FAFAFA", minWidth: 400 }}>
      {/* Toggle Graph/Table */}
      <Button
        onClick={() => setShowGraph((prev) => !prev)}
        appearance="primary"
        spacing="compact"
        style={{ marginBottom: 16 }}
      >
        {showGraph ? "Show Table" : "Show Graph"}
      </Button>

      {/* Conditional View */}
      {showGraph ? (
        <ActivityGraph data={filteredData} selectedFields={filters.field} />
      ) : (
        <div style={tableStyle}>
          <DynamicTable
            head={{
              cells: [
                { key: "author", content: <strong style={{ color: blue }}>Author</strong>, isSortable: false, width: 20 },
                { key: "field", content: <strong style={{ color: blue }}>Field/Content</strong>, isSortable: false, width: 25 },
                { key: "from", content: <strong style={{ color: blue }}>From</strong>, isSortable: false, width: 15 },
                { key: "to", content: <strong style={{ color: blue }}>To</strong>, isSortable: false, width: 15 },
                { key: "date", content: <strong style={{ color: blue }}>Date</strong>, isSortable: false, width: 20 },
              ],
            }}
            rows={rows}
            rowsPerPage={pageSize}
            isFixedSize
            isLoading={loading}
            emptyView={
              <div style={{ textAlign: "center", padding: 32 }}>
                <p style={{ fontSize: 16, color: "#6b778c" }}>
                  {hasActiveFilters ? "No activities match your filters" : "No activities found"}
                </p>
                <p style={{ fontSize: 14, color: "#6b778c" }}>
                  {hasActiveFilters ? "Try adjusting or clearing filters." : "No change log entries for this issue yet."}
                </p>
                {hasActiveFilters && (
                  <Button appearance="link" onClick={clearFilters} style={{ color: blue }}>
                    Clear all filters
                  </Button>
                )}
              </div>
            }
          />
        </div>
      )}

      {/* Header and Controls */}
      <div
        style={{
          padding: 18,
          background: "#FAFAFA",
          minWidth: 400,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 16,
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <h3 style={{ margin: 0, color: blue }}>Issue Change Log</h3>
              <Button
                appearance="primary"
                onClick={handleManualRefresh}
                isLoading={loading}
                spacing="compact"
                title="Refresh data"
                style={{ backgroundColor: blue, border: "none" }}
              >
                {loading ? "Refreshing..." : "Refresh"}
              </Button>
            </div>
            <p style={{ margin: "4px 0 0 0", color: "#3385c6", fontSize: 14 }}>
              {sortedData.length} {sortedData.length === 1 ? "activity" : "activities"}
              {hasActiveFilters && ` (${filteredData.length} filtered)`}
            </p>
          </div>

          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {hasActiveFilters && (
              <Button appearance="subtle" onClick={clearFilters}>
                Clear Filters
              </Button>
            )}
            <Button
              appearance="primary"
              onClick={() => exportCSV(sortedData, userTimeZone)}
              isDisabled={sortedData.length === 0}
              style={{ backgroundColor: blue, border: "none" }}
            >
              Export CSV
            </Button>
          </div>
        </div>

        {/* Filter Bar */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 90,
            background: blueHighlight,
            borderRadius: 6,
            border: `1px solid ${border}`,
            alignItems: "center",
            padding: "12px 16px",
            marginBottom: 12,
          }}
        >
          {/* Author Filter */}
          <div style={{ width: 200 }} ref={authorRef}>
            <label style={{ fontSize: 13, color: blue, fontWeight: "bold" }}>Author</label>
            <Select
              inputId="author-filter"
              placeholder="Select author(s)…"
              options={filterOptions.authors}
              value={filters.author.map((a) => filterOptions.authors.find((o) => o.value === a))}
              onChange={(selectedOptions) =>
                updateFilter("author", selectedOptions ? selectedOptions.map((o) => o.value) : [])
              }
              isMulti
              closeMenuOnSelect={false}
              menuIsOpen={authorMenuOpen}
              onMenuOpen={() => setAuthorMenuOpen(true)}
              onMenuClose={() => setAuthorMenuOpen(false)}
              hideSelectedOptions={false}
              components={{
                Option,
                MultiValue: () => null,
                ValueContainer: ({ getValue }) => {
                  const length = getValue().length;
                  return (
                    <div style={{ padding: "6px 8px" }}>
                      {length === 0
                        ? "Select author(s)…"
                        : `${length} author${length > 1 ? "s" : ""} selected`}
                    </div>
                  );
                },
              }}
              isSearchable
              maxMenuHeight={200}
              styles={{
                container: (base) => ({ ...base, maxWidth: 220, background: "white" }),
              }}
            />
          </div>

          {/* Field Filter */}
          <div style={{ width: 200 }} ref={fieldRef}>
            <label style={{ fontSize: 13, color: blue, fontWeight: "bold" }}>Field</label>
            <Select
              inputId="field-filter"
              placeholder="Select field(s)…"
              options={filterOptions.fields}
              value={filters.field.map((f) => filterOptions.fields.find((o) => o.value === f))}
              onChange={(selectedOptions) =>
                updateFilter("field", selectedOptions ? selectedOptions.map((o) => o.value) : [])
              }
              isMulti
              closeMenuOnSelect={false}
              menuIsOpen={fieldMenuOpen}
              onMenuOpen={() => setFieldMenuOpen(true)}
              onMenuClose={() => setFieldMenuOpen(false)}
              hideSelectedOptions={false}
              components={{
                Option,
                MultiValue: () => null,
                ValueContainer: ({ getValue }) => {
                  const length = getValue().length;
                  return (
                    <div style={{ padding: "6px 8px" }}>
                      {length === 0
                        ? "Select field(s)…"
                        : `${length} field${length > 1 ? "s" : ""} selected`}
                    </div>
                  );
                },
              }}
              isSearchable
              maxMenuHeight={200}
              styles={{
                container: (base) => ({ ...base, maxWidth: 220, background: "white" }),
              }}
            />
          </div>

          {/* From Filter */}
          <div style={{ width: 160 }}>
            <label style={{ fontSize: 13, color: blue, fontWeight: "bold" }}>From</label>
            <TextField
              placeholder="Filter from value..."
              value={filters.from}
              onChange={(e) => updateFilter("from", e.target.value)}
              elemAfterInput={
                filters.from && (
                  <Button appearance="subtle" spacing="compact" onClick={() => updateFilter("from", "")}>
                    ✕
                  </Button>
                )
              }
            />
          </div>

          {/* To Filter */}
          <div style={{ width: 160 }}>
            <label style={{ fontSize: 13, color: blue, fontWeight: "bold" }}>To</label>
            <TextField
              placeholder="Filter to value..."
              value={filters.to}
              onChange={(e) => updateFilter("to", e.target.value)}
              elemAfterInput={
                filters.to && (
                  <Button appearance="subtle" spacing="compact" onClick={() => updateFilter("to", "")}>
                    ✕
                  </Button>
                )
              }
            />
          </div>

          {/* Date Filter */}
          <div style={{ width: 120 }}>
            <label style={{ fontSize: 13, color: blue, fontWeight: "bold" }}>Date</label>
            <Select
              options={filterOptions.dates}
              placeholder="Select date"
              value={
                filters.date ? filterOptions.dates.find((d) => d.value === filters.date) : null
              }
              onChange={(selectedOption) =>
                updateFilter("date", selectedOption ? selectedOption.value : "")
              }
              isClearable
              maxMenuHeight={200}
              styles={{
                container: (base) => ({ ...base, maxWidth: 120, background: "white" }),
              }}
            />
          </div>
        </div>

        {/* Custom Date Pickers */}
        {filters.date === "custom" && (
          <div style={{ display: "flex", gap: 16, width: 336, marginLeft: 1080 }}>
            <div style={{ width: 120 }}>
              <strong>From Date</strong>
              <DatePicker
                value={fromDate || ""}
                onChange={(date) => {
                  setFromDate(date || "");
                  setCurrentPage(1);
                }}
                placeholder="Select from date"
                dateFormat="YYYY-MM-DD"
                isClearable
              />
            </div>
            <div style={{ width: 120 }}>
              <strong>To Date</strong>
              <DatePicker
                value={toDate || ""}
                onChange={(date) => {
                  setToDate(date || "");
                  setCurrentPage(1);
                }}
                placeholder="Select to date"
                dateFormat="YYYY-MM-DD"
                isClearable
              />
            </div>
          </div>
        )}

        {/* Table */}
        <div style={tableStyle}>
          <DynamicTable
            head={{
              cells: [
                { key: "author", content: <strong style={{ color: blue }}>Author</strong>, isSortable: false, width: 20 },
                { key: "field", content: <strong style={{ color: blue }}>Field/Content</strong>, isSortable: false, width: 25 },
                { key: "from", content: <strong style={{ color: blue }}>From</strong>, isSortable: false, width: 15 },
                { key: "to", content: <strong style={{ color: blue }}>To</strong>, isSortable: false, width: 15 },
                { key: "date", content: <strong style={{ color: blue }}>Date</strong>, isSortable: false, width: 20 },
              ],
            }}
            rows={rows}
            rowsPerPage={pageSize}
            isFixedSize
            isLoading={loading}
            emptyView={
              <div style={{ textAlign: "center", padding: 32 }}>
                <p style={{ fontSize: 16, color: "#6b778c" }}>
                  {hasActiveFilters ? "No activities match your filters" : "No activities found"}
                </p>
                <p style={{ fontSize: 14, color: "#6b778c" }}>
                  {hasActiveFilters
                    ? "Try adjusting or clearing filters."
                    : "No change log entries for this issue yet."}
                </p>
                {hasActiveFilters && (
                  <Button appearance="link" onClick={clearFilters} style={{ color: blue }}>
                    Clear all filters
                  </Button>
                )}
              </div>
            }
          />
        </div>

        {/* Pagination */}
        <div
          style={{
            marginTop: 20,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            background: blueHighlight,
            borderRadius: 6,
            padding: "10px 18px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ fontSize: 14, color: blue, fontWeight: "bold" }}>Items per page:</span>
            <Select
              options={[
                { label: "10", value: 10 },
                { label: "25", value: 25 },
                { label: "50", value: 50 },
                { label: "100", value: 100 },
              ]}
              value={{ label: String(pageSize), value: pageSize }}
              onChange={(val) => {
                const newSize = val?.value || 10;
                setPageSize(newSize);
                setCurrentPage(1);
              }}
              maxMenuHeight={200}
              styles={{
                container: (base) => ({ ...base, maxWidth: 80, background: "white" }),
              }}
            />
          </div>

          {totalPages > 1 && (
            <Pagination
              pages={Array.from({ length: totalPages }, (_, i) => `${i + 1}`)}
              selectedIndex={currentPage - 1}
              onChange={(_, page) => setCurrentPage(Number(page))}
            />
          )}
        </div>
      </div>
    </div>
  );
};
return (
    <div style={{ fontFamily: "Inter,Segoe UI,sans-serif" }}>
      <Tabs selected={activeTab} onChange={setActiveTab} id="tabs">
        <TabList>
          <Tab>📊 Dashboard</Tab>
          <Tab>📋 Activities</Tab>
        </TabList>

        <TabPanel>
          <Dashboard />
        </TabPanel>

        <TabPanel>
          <RenderActivitiesTab />
        </TabPanel>
      </Tabs>
    </div>
  );
}
