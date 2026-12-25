import { Body, Controller, Get, Header, Inject, Put, UseGuards } from "@nestjs/common";
import { systemUptime as C } from "@repo/contracts";
import { SERVICE_ALERT_SETTINGS, type ServiceAlertSettingsPort } from "../../application/system/service-alert-settings";
import { PlatformOperatorGuard } from "../guards/platform-operator.guard";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";

const read = C.operations.getServiceAlertSettings;
const save = C.operations.setServiceAlertSettings;

@Controller()
@UseGuards(PlatformOperatorGuard)
export class ServiceAlertSettingsController {
  constructor(@Inject(SERVICE_ALERT_SETTINGS) private readonly settings: ServiceAlertSettingsPort) {}

  @Get(read.path)
  @Header("Cache-Control", "private, no-store")
  async get() {
    return read.out.parse(await this.settings.get());
  }

  @Put(save.path)
  @Header("Cache-Control", "private, no-store")
  async set(@Body(new ZodBodyPipe(save.in)) body: ReturnType<typeof save.in.parse>) {
    return save.out.parse(await this.settings.set(body.recipients));
  }
}
