import { useState } from "react";
import { searchKey, type Room } from "./schedule";

export function RoomSelect({
  rooms,
  id,
  value,
  change,
  locked,
  optional,
}: {
  rooms: Room[];
  id: string;
  value: string;
  change: (id: string) => void;
  locked?: boolean;
  optional?: boolean;
}) {
  const [filter, setFilter] = useState("");
  const canFilter = !locked && rooms.length > 5;
  const term = canFilter ? searchKey(filter) : "";
  const matches = term ? rooms.filter((r) => searchKey(r.name).includes(term)) : rooms;
  return (
    <>
      {canFilter && (
        <input
          type="search"
          aria-label="筛选团队会话"
          placeholder="搜索频道或私聊"
          data-testid={id + "-filter"}
          value={filter}
          onChange={(e) => {
            const next = e.target.value;
            setFilter(next);
            const selected = rooms.find((r) => r.roomId === value);
            if (value && (!selected || !searchKey(selected.name).includes(searchKey(next)))) {
              change("");
            }
          }}
        />
      )}
      <label>
        {optional ? "团队会话（选填）" : "团队会话"}
        <select
          required={!optional}
          data-testid={id}
          value={value}
          onChange={(e) => change(e.target.value)}
          disabled={locked}
        >
          <option value="">{term && !matches.length ? "未找到匹配的会话" : optional ? "不关联会话" : "选择频道或私聊"}</option>
          {matches.map((r) => (
            <option key={r.roomId} value={r.roomId}>
              {r.name}
            </option>
          ))}
          {locked && !rooms.some((r) => r.roomId === value) && <option value={value}>原预约会话</option>}
        </select>
        {!optional && !rooms.length && !locked && <small>还没有可用的会话，请先在消息中加入频道或创建私聊。</small>}
      </label>
    </>
  );
}
