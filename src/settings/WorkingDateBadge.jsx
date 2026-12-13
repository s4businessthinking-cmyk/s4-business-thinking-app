import { useEffect, useState } from "react";
import { loadWorkingDay, onWorkingDayChange, workingDay } from "../utils/workingDate.js";

const fmt = (day) => (day ? `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}` : "");

// Header mark while the owner's working date (Settings -> Options) is not today, so a back-dated session is never forgotten.
// compact: a phone header has no room for the words - the date alone, in the same yellow mark.
export default function WorkingDateBadge({ lang = "en", shopId = "", isOwner = false, compact = false }) {
  const [day, setDay] = useState(workingDay);
  useEffect(() => {
    setDay(loadWorkingDay({ shopId, isOwner }));
    return onWorkingDayChange(setDay);
  }, [shopId, isOwner]);
  if (!day) return null;
  return (
    <span role="status" title={lang === "bn" ? "নতুন এন্ট্রি এই তারিখে শুরু হচ্ছে। Settings > Options থেকে আজকের তারিখে ফিরুন।" : "New entries start on this date. Go back to today in Settings > Options."}
      style={{ padding: compact ? "2px 6px" : "3px 10px", borderRadius: 6, border: "1px solid #b45309", background: "#fef3c7", color: "#92400e", fontSize: compact ? 11 : 12, fontWeight: 800, whiteSpace: "nowrap" }}>
      {compact ? fmt(day) : `${lang === "bn" ? "কাজের তারিখ" : "Working date"}: ${fmt(day)}`}
    </span>
  );
}
