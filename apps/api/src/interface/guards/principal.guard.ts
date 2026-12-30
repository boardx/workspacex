/**
 * Global auth guard -- one of the three mandatory runtime gates in `architecture.md`.
 *
 * It enforces exactly one structural constraint: the principal a handler receives is
 * non-null. The decision logic (two-layer intersection) belongs to the `identity` bundle,
 * and enforcement belongs to PG RLS. Three distinct positions, none of which can stand in
 * for another (UC-0.6 R5).
 *
 * Two rules that must not be broken:
 *   - Cannot identify the principal => 401. Never pass an anonymous principal through.
 *   - Resolution dependency unavailable => reject, never degrade to allowing the request
 *     (the same rule as identity's `AUTH_SERVICE_UNAVAILABLE`).
 */
import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  Optional,
  SetMetadata,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import {
  PRINCIPAL_RESOLVER_PORT,
  type PrincipalResolverPort,
} from "../../application/ports/principal-resolver.port";
import { IS_PUBLIC } from "../public.decorator";
import { isMeetingGuestToken } from "../../application/workspace-messaging/meeting-guests";
import {
  WORKSPACE_PRESENCE_REGISTRY, type WorkspacePresenceRegistry,
} from "../../application/workspace-messaging/presence-registry";

const GUEST_ACTION = Symbol("meeting-guest-action");
type GuestAction = "join" | "seat";
/** Explicit per-handler opt-in. A meeting pass is never an account bearer. */
export const AcceptMeetingGuest = (action: GuestAction): MethodDecorator => SetMetadata(GUEST_ACTION, action);

@Injectable()
export class PrincipalGuard implements CanActivate {
  constructor(
    @Inject(PRINCIPAL_RESOLVER_PORT) private readonly resolver: PrincipalResolverPort,
    @Inject(Reflector) private readonly reflector: Reflector,
    @Optional() @Inject(WORKSPACE_PRESENCE_REGISTRY) private readonly presence?: WorkspacePresenceRegistry,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true;

    const req = ctx
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | string[] | undefined>; principal?: unknown;
        params?: { roomId?: string; huddleId?: string } }>();
    const auth = req.headers.authorization;
    const token = typeof auth === "string" && /^Bearer /i.test(auth) ? auth.slice(7) : "";
    if (isMeetingGuestToken(token)) {
      const action = this.reflector.get<GuestAction | undefined>(GUEST_ACTION, ctx.getHandler());
      const target = req.params?.roomId ?? req.params?.huddleId;
      const guest = action && target && this.presence?.temporaryGuests.resolve(token, action, target);
      if (!guest) throw new UnauthorizedException("unauthenticated");
      req.principal = guest;
      return true;
    }
    let principal;
    try {
      principal = await this.resolver.resolve(req.headers);
    } catch {
      // Dependency failure => reject. Degrading to allow is the most common disguise for
      // "there is no auth layer at all".
      throw new ServiceUnavailableException("auth_unavailable");
    }
    if (!principal) throw new UnauthorizedException("unauthenticated");
    req.principal = principal;
    return true;
  }
}
