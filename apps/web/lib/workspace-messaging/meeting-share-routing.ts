// A publisher names both ends of a single optional hop. The direct path stays
// active until the viewer has received a live track carrying this exact share.
export interface ShareNotice {
  volunteer?: boolean;
  capacity?: number;
  need?: boolean;
  ticket?: string;
  targets?: string[];
  helper?: string;
  carrying?: string;
  watching?: string;
  via?: string;
}

export interface ShareLink {
  id: string;
  remote?: ShareNotice;
  connected: boolean;
  interrupted?: boolean;
  restored?: boolean;
  constrained: boolean;
  direct?: MediaStreamTrack;
  forwarded?: MediaStreamTrack;
}

export interface SharePlan {
  notice: ShareNotice;
  send?: MediaStreamTrack;
  watch?: MediaStreamTrack;
  skip?: boolean;
}

export function readNotice(value: unknown): ShareNotice {
  if (!value || typeof value !== "object") return {};
  const data = value as Record<string, unknown>;
  const field = (v: unknown) => typeof v === "string" && v.length <= 256 ? v : undefined;
  return {
    volunteer: data.volunteer === true,
    need: data.need === true,
    capacity: typeof data.capacity === "number" && Number.isFinite(data.capacity) ? Math.max(0, Math.min(70, data.capacity)) : 0,
    ticket: field(data.ticket), helper: field(data.helper),
    carrying: field(data.carrying), watching: field(data.watching), via: field(data.via),
    targets: Array.isArray(data.targets) ? data.targets.slice(0, 4).filter(id => typeof id === "string") : [],
  };
}

function live(track?: MediaStreamTrack) {
  return track?.kind === "video" && track.readyState === "live" && !track.muted;
}

export function routeShares(self: string, ticket: string | undefined, volunteer: boolean, links: ShareLink[],
  kind: "screen" | "camera" = "screen", capacity = 50) {
  const camera = kind === "camera";
  // Two separate slots. Never send a forwarded track back through either one.
  const eligible = volunteer && (camera || !ticket);
  const plans = new Map<string, SharePlan>();
  const available = links.filter(link => link.connected && !link.constrained);
  for (const link of links) {
    plans.set(link.id, { notice: { ticket, capacity, need: !!link.interrupted, volunteer: eligible && !link.constrained } });
  }
  if (ticket) {
    const helpers = available.filter(link => link.remote?.volunteer && !link.remote.need && !link.interrupted)
      .sort((a,b) => (b.remote?.capacity ?? 0) - (a.remote?.capacity ?? 0) || a.id.localeCompare(b.id))
      .slice(0, Math.min(2, Math.floor(links.length / 2)));
    // A viewer may reach a volunteer even when its direct media path to the
    // publisher failed. Both still have the authenticated signaling channel.
    const targets = links.filter(link => !link.constrained && !helpers.includes(link) &&
      (!camera || link.interrupted || link.remote?.need))
      .sort((a, b) => Number(a.connected) - Number(b.connected));
    if (helpers.length) {
      targets.slice(0, helpers.length * 4).forEach((viewer, i) => {
        const helper = helpers[i % helpers.length]!;
        const id = helper.id;
        const plan = plans.get(viewer.id)!;
        plan.notice.helper = id;
        (plans.get(id)!.notice.targets ??= []).push(viewer.id);
        plan.skip = !camera && viewer.remote?.watching === ticket && viewer.remote.via === id;
      });
    }
  }

  let remaining = camera ? 2 : 4;
  for (const origin of links) {
    if (origin.constrained) continue;
    const source = origin.remote;
    // A helper can only use the direct slot for this source and ticket.
    if (!source?.ticket || !source.ticket.startsWith(selfPrefix(origin.id))) continue;
    if (eligible && origin.connected && live(origin.direct)) {
      for (const id of source.targets ?? []) {
        const target = plans.get(id);
        if (!remaining || !target || target.send || id === origin.id || !available.some(link => link.id === id)) continue;
        remaining--;
        target.send = origin.direct;
        target.notice.carrying = source.ticket;
      }
    }
    const helper = available.find(link => link.id === source.helper);
    const restored = origin.restored && origin.connected && live(origin.direct);
    if (!restored && (!camera || origin.interrupted) && helper && helper.id !== origin.id && helper.id !== self && helper.remote?.carrying === source.ticket &&
        live(helper.forwarded)) {
      const plan = plans.get(origin.id)!;
      plan.watch = helper.forwarded;
      plan.notice.watching = source.ticket;
      plan.notice.via = helper.id;
    }
  }
  return plans;
}

function selfPrefix(id: string) { return id.length + ":" + id + ":"; }

export function shareTicket(id: string) { return selfPrefix(id) + crypto.randomUUID(); }
