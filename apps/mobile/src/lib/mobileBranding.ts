import { msg } from "gt-react-native";
import { m as resolveCopy } from "../i18n/messages";
export type MobileStageLabel = "Dev" | "Nightly";

export function resolveMobileStageLabel(appVariant: unknown): MobileStageLabel | null {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- release channel names
  if (appVariant === "development") return "Dev";
  // oxlint-disable-next-line t3code/no-untranslated-copy -- release channel names
  if (appVariant === "preview") return "Nightly";
  return null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Display the embedded build instant in the device timezone; accept older local stamps too. */
export function formatMobileBuildLabel(buildTimestamp: unknown): string | null {
  if (typeof buildTimestamp !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(buildTimestamp);
  if (!match) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(buildTimestamp)) return null;
    const date = new Date(buildTimestamp);
    if (Number.isNaN(date.getTime())) return null;
    const value1 = date.toLocaleString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    return resolveCopy(msg`Built ${{ value1 }}`);
  }
  const month = MONTHS[Number(match[2]) - 1];
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (!month || hour > 23 || minute > 59) return null;
  const clock = `${hour % 12 === 0 ? 12 : hour % 12}:${match[5]} ${hour < 12 ? "AM" : "PM"}`;
  return resolveCopy(
    msg`Built ${{ month }} ${{ value2: Number(match[3]) }}, ${{ value3: match[1] }} · ${{ clock }}`,
  );
}
