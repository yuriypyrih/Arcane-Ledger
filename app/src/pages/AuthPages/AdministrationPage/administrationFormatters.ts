import type { UserRole } from "../../../types/auth";

const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const activityDateFormatter = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });
const activityTimeFormatter = new Intl.DateTimeFormat("en-GB", { timeStyle: "short" });

export function formatAdministrationDate(
  value: string | null,
  format: "date" | "dateTime" = "date"
): string {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  if (format === "dateTime") {
    return `${activityDateFormatter.format(date)} - ${activityTimeFormatter.format(date)}`;
  }

  return dateFormatter.format(date);
}

export function formatAdministrationRole(role: UserRole): string {
  return role.charAt(0).toUpperCase() + role.slice(1);
}
