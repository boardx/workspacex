import { BadRequestException, Body, Controller, Get, Inject, Put } from "@nestjs/common";
import { NotificationPreferences } from "@repo/contracts/notifications";
import { NOTIFICATION_PREFERENCES, type NotificationPreferencesStore } from "../../application/notifications/preferences";
import { assertPrincipal, type Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";

@Controller("/notifications/preferences")
export class NotificationPreferencesController {
  constructor(@Inject(NOTIFICATION_PREFERENCES) private readonly preferences: NotificationPreferencesStore) {}

  @Get()
  get(@CurrentPrincipal() principal: Principal | null) {
    assertPrincipal(principal);
    return this.preferences.get(principal);
  }

  @Put()
  update(@CurrentPrincipal() principal: Principal | null, @Body() body: unknown) {
    assertPrincipal(principal);
    const parsed = NotificationPreferences.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException("invalid_notification_preferences");
    return this.preferences.update(principal, parsed.data);
  }
}
