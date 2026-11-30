import { Controller, Get, Header, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AppService } from '../app.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { HealthPageService } from './health-page.service.js';
import { KeepAliveService } from './keep-alive.service.js';

@Controller('health')
export class HealthController {
  constructor(
    private readonly appService: AppService,
    private readonly page: HealthPageService,
    private readonly keepAlive: KeepAliveService,
  ) {}

  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  getDashboard(): string {
    return this.page.getHtml();
  }

  @Get('live')
  getLiveness() {
    return { status: 'ok', service: 'jaynstan-server' };
  }

  @Get('ready')
  async getReadiness(@Res() response: Response) {
    const checks = await this.appService.getDependencyStatus();
    const healthy = Object.values(checks).every((status) => status === 'connected');
    return response.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'error', checks });
  }

  @Get('data')
  async getData() {
    const checks = await this.appService.getDependencyStatus();
    const healthy = Object.values(checks).every((status) => status === 'connected');
    return {
      status: healthy ? 'ok' : 'error',
      service: 'jaynstan-server',
      version: '1.0.0',
      uptime: process.uptime(),
      checks,
      keepAlive: this.keepAlive.getState(),
    };
  }

  @Get('keep-alive')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'superadmin')
  getKeepAliveState() {
    return this.keepAlive.getState();
  }

  @Post('keep-alive/toggle')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'superadmin')
  toggleKeepAlive() {
    return this.keepAlive.toggle();
  }

  @Post('ping')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'superadmin')
  ping() {
    return this.keepAlive.manualPing();
  }
}
