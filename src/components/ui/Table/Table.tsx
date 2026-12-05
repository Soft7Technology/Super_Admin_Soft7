"use client";

import { ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import EmptyState from "../EmptyState";
import Skeleton from "../Skeleton";
import styles from "./Table.module.css";

export interface Column<T> {
  key: string;
  header: ReactNode;
  sortable?: boolean;
  render?: (row: T) => ReactNode;
  width?: string;
  align?: "left" | "center" | "right";
  /** Pin the column to an edge so it stays visible while the table scrolls horizontally. */
  sticky?: "left" | "right";
}

export interface TableProps<T> {
  columns: Column<T>[];
  data: T[];
  onSort?: (key: string) => void;
  sortKey?: string;
  sortOrder?: "asc" | "desc";
  onRowClick?: (row: T) => void;
  rowKey?: (row: T, index: number) => string | number;
  loading?: boolean;
  emptyMessage?: ReactNode;
  emptyDescription?: ReactNode;
  className?: string;
  /** Max height of the scroll area (e.g. "65vh"). Enables vertical scrolling with a fixed header. */
  maxHeight?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function Table<T extends Record<string, any>>({
  columns,
  data,
  onSort,
  sortKey,
  sortOrder,
  onRowClick,
  rowKey,
  loading = false,
  emptyMessage = "No data available",
  emptyDescription,
  className,
  maxHeight,
}: TableProps<T>) {
  const stickyClass = (column: Column<T>) =>
    column.sticky === "right" ? styles.stickyRight : column.sticky === "left" ? styles.stickyLeft : undefined;

  const sortIcon = (key: string) =>
    sortKey !== key ? (
      <ArrowUpDown size={13} />
    ) : sortOrder === "asc" ? (
      <ArrowUp size={13} />
    ) : (
      <ArrowDown size={13} />
    );

  return (
    <div
      className={cn(styles.container, maxHeight && styles.scrollY, className)}
      style={maxHeight ? { maxHeight } : undefined}
    >
      <table className={styles.table}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                style={{ width: column.width }}
                aria-sort={
                  sortKey === column.key ? (sortOrder === "asc" ? "ascending" : "descending") : undefined
                }
                className={cn(
                  styles.th,
                  styles[column.align || "left"],
                  column.sortable && styles.sortable,
                  sortKey === column.key && styles.sorted,
                  stickyClass(column),
                )}
                onClick={() => column.sortable && onSort?.(column.key)}
              >
                {column.header}
                {column.sortable && <span className={styles.sortIcon}>{sortIcon(column.key)}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <tr key={i} className={cn(styles.row, styles.skeletonRow)}>
                {columns.map((column) => (
                  <td key={column.key} className={styles.td}>
                    <Skeleton className="h-3.5 w-3/4" />
                  </td>
                ))}
              </tr>
            ))
          ) : data.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className={styles.empty}>
                <EmptyState title={emptyMessage} description={emptyDescription} />
              </td>
            </tr>
          ) : (
            data.map((row, index) => (
              <tr
                key={rowKey ? rowKey(row, index) : index}
                className={cn(styles.row, onRowClick && styles.clickable)}
                onClick={() => onRowClick?.(row)}
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={cn(styles.td, styles[column.align || "left"], stickyClass(column))}
                  >
                    {column.render ? column.render(row) : row[column.key] ?? "—"}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export { Table };
