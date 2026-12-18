import type { DateOption } from "../types/date.type.js"; 

export const getToday = (
  format = "yyyy-mm-dd",
  value: string | Date | null = null,
  option: DateOption = {},
): string => {
  const now = value ? new Date(value) : new Date();

  if (value && typeof value === "string") {
    const hasTime = /(\d{2}:\d{2})(:\d{2})?/.test(value);

    if (!hasTime) {
      now.setHours(0, 0, 0, 0);
    }
  }

  const { days = 0, weeks = 0, months = 0, years = 0 } = option;

  now.setFullYear(now.getFullYear() + years);
  now.setMonth(now.getMonth() + months);
  now.setDate(now.getDate() + weeks * 7 + days);

  const monthsName = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
  ] as const;

  const daysName = [
    "Minggu",
    "Senin",
    "Selasa",
    "Rabu",
    "Kamis",
    "Jumat",
    "Sabtu",
  ] as const;

  const map: Record<string, string> = {
    yyyy: String(now.getFullYear()),
    yy: String(now.getFullYear()).slice(-2),
    MM: monthsName[now.getMonth()] ?? "",
    DD: daysName[now.getDay()] ?? "",
    mm: String(now.getMonth() + 1).padStart(2, "0"),
    dd: String(now.getDate()).padStart(2, "0"),
    hh: String(now.getHours()).padStart(2, "0"),
    ii: String(now.getMinutes()).padStart(2, "0"),
    ss: String(now.getSeconds()).padStart(2, "0"),
  };

  return Object.entries(map).reduce(
    (str, [key, val]) => str.replace(new RegExp(key, "g"), val),
    format,
  );
};

export const isValidISODate = (dateStr: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;

  const [yearStr, monthStr, dayStr] = dateStr.split("-");
  const year = parseInt(yearStr);
  const month = parseInt(monthStr) - 1;
  const day = parseInt(dayStr);

  const d = new Date(year, month, day);

  const isRealDate =
    d.getFullYear() === year &&
    d.getMonth() === month &&
    d.getDate() === day;

  const isLogical = year >= 2000 && year <= 2100;

  return isRealDate && isLogical;
};

export const isValidSAPDate = (dateStr: string) : boolean => {
  if (!/^\d{8}$/.test(dateStr)) return false;

  const year = parseInt(dateStr.substring(0, 4));
  const month = parseInt(dateStr.substring(4, 6)) - 1;
  const day = parseInt(dateStr.substring(6, 8));

  const d = new Date(year, month, day);

  const isRealDate =
    d.getFullYear() === year &&
    d.getMonth() === month &&
    d.getDate() === day;

  const isLogical = year >= 2000 && year <= 2100;

  return isRealDate && isLogical;
};