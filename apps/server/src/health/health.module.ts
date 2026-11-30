import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { HealthController } from './health.controller.js';
import { HealthPageService } from './health-page.service.js';
import { KeepAliveService } from './keep-alive.service.js';

@Module({
  imports: [CoreModule, AuthModule],
  controllers: [HealthController],
  providers: [HealthPageService, KeepAliveService],
  exports: [KeepAliveService],
})
export class HealthModule {}
