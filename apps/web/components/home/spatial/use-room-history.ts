import { useState } from "react";

export type RoomItem = { id: string; zone: number; title: string; href: string };

// LiveHome is client-only and mounted per identity. Treat storage as a hint,
// never as a source of titles, destinations, permissions or project data.
export function useRoomHistory(orgId: string, userId: string, records: RoomItem[], zone: number) {
  const key = "wsx.home.last.v1:" + JSON.stringify([orgId, userId]);
  const [last, setLast] = useState(() => {
    try {
      return { key, id: window.localStorage.getItem(key) };
    } catch {
      return { key, id: null };
    }
  });
  const previous = last.key === key && records.find((r) => r.id === last.id && (zone === -1 || r.zone === zone));
  const item = previous || (zone >= 0 ? records.find((r) => r.zone === zone) : undefined);
  function remember(id: string) {
    setLast({ key, id });
    try {
      window.localStorage.setItem(key, id);
    } catch {
      // Storage is optional. Opening a link must still work.
    }
  }
  return { item, returning: Boolean(previous), remember };
}
