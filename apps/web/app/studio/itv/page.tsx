import { redirect } from "next/navigation";

function serializeSearchParams(
  searchParams?: Record<string, string | string[] | undefined>,
): string {
  if (!searchParams) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === "string") {
      params.set(key, value);
    } else if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    }
  }
  return params.toString();
}

/**
 * `/studio/itv` 别名路由：重定向到现行 `/itv` 并完整保留 `?guest=1` 等查询参数。
 */
export default function StudioItvRedirectPage({
  searchParams,
}: {
  searchParams?: Record<string, string | string[] | undefined>;
} = {}) {
  const qs = serializeSearchParams(searchParams);
  redirect(qs ? `/itv?${qs}` : "/itv");
}
