export type DealGrade = "A" | "B" | "C" | "D" | "F";

export type DealScore = {
  value: number;
  grade: DealGrade;
  reason: string;
};

export type ShortlistItem = {
  key: string;
  title: string;
  type: "business" | "property";
  price: string | null;
  url: string;
  address: string | null;
  image: string | null;
  shopFeatures: string[] | null;
  score: DealScore | null;
  lat: number | null;
  lon: number | null;
  addedAt: number;
};

export function gradeBadgeClass(grade: DealGrade): string {
  switch (grade) {
    case "A":
    case "B":
      return "bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300";
    case "C":
      return "bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300";
    default:
      return "bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300";
  }
}

export const SHORTLIST_STORAGE_KEY = "cpl:shortlist";
